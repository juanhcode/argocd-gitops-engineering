# Read-Only EKS / AWS Checks

Every command here is read-only. The user runs them with their own AWS credentials. The
Argo CD MCP server cannot run them. Replace `<...>` placeholders. Add `--region` and
`--profile` as needed.

## Cluster and endpoint

```bash
aws eks describe-cluster --name <cluster> \
  --query 'cluster.{status:status,version:version,endpoint:endpoint,auth:accessConfig.authenticationMode,vpc:resourcesVpcConfig}'
```

## Access entries (authenticationMode API / API_AND_CONFIG_MAP)

```bash
aws eks list-access-entries --cluster-name <cluster>
aws eks describe-access-entry --cluster-name <cluster> --principal-arn <argocd-role-arn>
aws eks list-associated-access-policies --cluster-name <cluster> --principal-arn <argocd-role-arn>
```

Legacy mode:
```bash
kubectl -n kube-system get configmap aws-auth -o yaml
```

## Argo CD's AWS identity

```bash
# IRSA: role annotation on Argo CD service accounts
kubectl -n argocd get sa argocd-application-controller argocd-server \
  -o jsonpath='{range .items[*]}{.metadata.name}{"\t"}{.metadata.annotations.eks\.amazonaws\.com/role-arn}{"\n"}{end}'
# EKS Pod Identity associations (on the cluster that runs Argo CD)
aws eks list-pod-identity-associations --cluster-name <argocd-cluster> --namespace argocd
# Trust policy of the role Argo CD assumes
aws iam get-role --role-name <role-name> --query 'Role.AssumeRolePolicyDocument'
```

## Node groups and capacity

```bash
aws eks list-nodegroups --cluster-name <cluster>
aws eks describe-nodegroup --cluster-name <cluster> --nodegroup-name <ng> \
  --query 'nodegroup.{status:status,scaling:scalingConfig,instanceTypes:instanceTypes,health:health,nodeRole:nodeRole}'
kubectl get nodes -o wide
kubectl describe nodes | grep -A6 'Allocated resources'
# Karpenter (if used)
kubectl get nodepools,nodeclaims
```

## ECR

```bash
aws ecr describe-images --registry-id <account> --repository-name <repo> \
  --image-ids imageTag=<tag> --region <region>
aws ecr get-repository-policy --registry-id <account> --repository-name <repo>   # cross-account
aws iam list-attached-role-policies --role-name <node-role-name>                    # expect an ECR pull policy
aws ec2 describe-vpc-endpoints --filters Name=vpc-id,Values=<vpc-id> \
  --query 'VpcEndpoints[].ServiceName'                                              # ecr.api / ecr.dkr / s3
```

## Networking

```bash
aws ec2 describe-subnets --subnet-ids <subnet-ids> \
  --query 'Subnets[].{id:SubnetId,az:AvailabilityZone,free:AvailableIpAddressCount,tags:Tags}'
kubectl -n kube-system get daemonset aws-node -o jsonpath='{.spec.template.spec.containers[0].env}'
kubectl -n kube-system get deploy aws-load-balancer-controller
```

## Storage

```bash
aws eks describe-addon --cluster-name <cluster> --addon-name aws-ebs-csi-driver \
  --query 'addon.{status:status,version:addonVersion,role:serviceAccountRoleArn}'
kubectl get storageclass
```
