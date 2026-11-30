---
name: eks-integration
description: Amazon EKS specific guidance for Argo CD deployments - Argo CD to EKS cluster connectivity and authentication, IAM roles (IRSA, EKS Pod Identity), EKS access entries and aws-auth, node groups and Karpenter capacity, VPC CNI networking and IP exhaustion, load balancers, EBS volumes, and ECR image pulls. Use when an Argo CD app targets EKS and the cause may be AWS-side, or when a registered EKS cluster shows a failed connection. Keywords - eks, aws, ecr, iam, irsa, pod identity, access entry, aws-auth, node group, karpenter, vpc cni, alb, ebs.
license: Apache-2.0
metadata:
  power: argocd-gitops-engineering
  version: "1.0.0"
---

# EKS Integration

## Scope and boundaries

- **The Argo CD MCP server has no AWS API access.** Everything AWS-side is inferred from
  Argo CD evidence (cluster connection state, events, sync messages) and must be
  **confirmed with the AWS CLI or console by the user**, or with a separately configured
  AWS integration (for example an AWS-provided MCP server, whose tools you must verify
  before relying on them).
- **Argo CD does not provision EKS.** Clusters, node groups, IAM roles, access entries,
  VPCs, subnets and ECR repositories are owned by Terraform/OpenTofu, eksctl,
  CloudFormation/CDK or Crossplane. Remediation for those lives in **that** tool's code,
  not in Argo CD.
- Only suggest **read-only** AWS commands (`describe-*`, `list-*`, `get-*`). Commands that
  change AWS resources go through the owning IaC and its review process.

Read-only command catalog: [references/eks-checks.md](references/eks-checks.md).

## 1. Argo CD → EKS cluster connectivity

Signal: `list_clusters` → `connectionState.status: Failed`, or app sync errors mentioning
the cluster API.

| Message | Likely cause | Confirm with |
|---|---|---|
| `the server has asked for the client to provide credentials` / `Unauthorized` | Argo CD's IAM principal is not authorized in the cluster: no access entry (or aws-auth mapping), or the role it assumes is wrong | `aws eks list-access-entries`, `describe-access-entry`, `list-associated-access-policies` |
| `is forbidden: User "arn:aws:..." cannot list resource` | Authenticated, but the access policy or Kubernetes RBAC is too narrow | `list-associated-access-policies`; RoleBindings for the mapped username/groups |
| `dial tcp ... i/o timeout` | Network path: private-only endpoint not reachable from the Argo CD VPC, security groups, `publicAccessCidrs` | `aws eks describe-cluster --query cluster.resourcesVpcConfig` |
| `x509: certificate signed by unknown authority` | Wrong `caData` in the cluster secret | Compare with `cluster.certificateAuthority` |
| `failed to get token` / `AccessDenied ... sts:AssumeRole` | IRSA or Pod Identity misconfigured on the Argo CD controller/server SAs, or the trust policy of `roleARN` | IAM role trust policy; SA annotation `eks.amazonaws.com/role-arn` or Pod Identity association |

How Argo CD authenticates to EKS: the cluster Secret (`argocd.argoproj.io/secret-type: cluster`)
carries `config.awsAuthConfig: {clusterName, roleARN}`. Argo CD uses its pod's AWS
identity (IRSA or EKS Pod Identity) to obtain an EKS token, optionally after assuming
`roleARN`. The resulting IAM principal must be authorized in the target cluster.

### Access entries vs aws-auth
- Clusters with `authenticationMode` `API` or `API_AND_CONFIG_MAP` use **access entries**
  (`aws eks create-access-entry` + `associate-access-policy`, managed in IaC).
- `CONFIG_MAP` mode uses the legacy `aws-auth` ConfigMap in `kube-system`.
- Least privilege: grant Argo CD's principal only the namespaces it deploys to, using a
  namespace-scoped access policy or Kubernetes RBAC. Grant cluster admin only if the
  Argo CD instance truly manages cluster-scoped add-ons.

## 2. ECR image pulls

Signals: `ImagePullBackOff` with an image host `<account>.dkr.ecr.<region>.amazonaws.com`.

| Event message | Cause | Fix owner |
|---|---|---|
| `not found` / `manifest unknown` | Tag or digest not in the repo (CI did not push, wrong region or account, lifecycle policy expired it) | CI / Git tag |
| `403 Forbidden` / `no basic auth credentials` / `denied` | Node IAM role lacks ECR pull permissions, or cross-account repo policy missing | IaC (IAM / repo policy) |
| `i/o timeout` to `api.ecr` or `dkr.ecr` | Private subnets without NAT or VPC endpoints (`ecr.api`, `ecr.dkr`, S3 gateway) | IaC (networking) |
| Pull-through cache path fails | Cache rule or upstream credentials | IaC |

Kubelet pulls ECR images with the **node's** IAM role (managed node groups, Karpenter
nodes, Fargate pod execution role), not the Pod's IRSA role.

## 3. Node groups and capacity

`FailedScheduling: Insufficient cpu/memory` on EKS means one of these:
- The managed node group is at `maxSize` (`describe-nodegroup` → `scalingConfig`), or has
  `health.issues`.
- Karpenter: NodePool `limits` reached, no instance type satisfies the requirements, or
  capacity was unavailable (Karpenter controller logs).
- Cluster Autoscaler not running, or not permitted to scale the ASG.
- Pods are pinned by selector or affinity to a group that cannot grow.

Capacity changes are infrastructure changes: they go to the node group or NodePool IaC,
and they have cost impact.

## 4. Networking (VPC CNI, load balancers)

| Signal | Cause |
|---|---|
| `FailedCreatePodSandBox ... failed to assign an IP address to container` | Subnet IP exhaustion or ENI limit (VPC CNI). Options: prefix delegation, larger or extra subnets, custom networking |
| `Too many pods` | Max-pods per instance type (ENI × IPs) |
| Service `LoadBalancer` / Ingress stuck Progressing | AWS Load Balancer Controller missing or lacking IAM; subnets missing `kubernetes.io/role/elb` or `kubernetes.io/role/internal-elb` tags; annotation errors (controller logs) |
| Pods cannot reach AWS APIs | Security groups for pods, NACLs, missing VPC endpoints |

## 5. Storage (EBS)

PVC Pending or `FailedAttachVolume` on EKS: EBS CSI driver add-on missing or without IAM
permissions; StorageClass `gp3` not defined as default; EBS volumes are AZ-bound, so a
StatefulSet Pod rescheduled to another AZ cannot attach its volume.

## Response requirements for EKS findings

In the diagnostic response, label each AWS-side cause **Hypothesis (AWS-side, not
verifiable via Argo CD MCP)** unless the user has supplied AWS command output. Include the
exact read-only command that would confirm it, and name the owning IaC system for the fix.
