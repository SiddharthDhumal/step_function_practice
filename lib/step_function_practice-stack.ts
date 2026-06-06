import * as cdk from 'aws-cdk-lib/core';
import { Construct } from 'constructs';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';


export class StepFunctionPracticeStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    const claimsTable = new dynamodb.Table(this, 'ClaimsTable',
      {
        tableName: 'claims-table',
        partitionKey: {
          name: "claimId",
          type: dynamodb.AttributeType.STRING
        }
      });

    const notificationTopic = new sns.Topic(this, 'NotificationTopic', {
      topicName: 'claim-notifications',
    });

    const dlq = new sqs.Queue(this, 'ClaimsDLQ',
      {
        queueName: 'claims-dlq',
        retentionPeriod: cdk.Duration.days(14)
      });

    const validateLambda = new lambda.Function(this, 'ValidateLambda', {
      functionName: 'ValidateLambda',
      runtime: lambda.Runtime.NODEJS_22_X,
      handler: 'validate.handler',
      code: lambda.Code.fromAsset('lambda/validate'),
    });

    const fraudcheckLambda = new lambda.Function(this, 'FraudCheckLambda', {
      functionName: 'FraudCheckLambda',
      runtime: lambda.Runtime.NODEJS_22_X,
      handler: 'fraudcheck.handler',
      code: lambda.Code.fromAsset('lambda/fraudcheck'),
    });

    const policyCheckLambda = new lambda.Function(this, 'PolicyCheckLambda', {
      functionName: 'PolicyCheckLambda',
      runtime: lambda.Runtime.NODEJS_22_X,
      handler: 'policycheck.handler',
      code: lambda.Code.fromAsset('lambda/policycheck'),
    });

    const customerNotificationLambda = new lambda.Function(this, 'CustomerNotificationLambda', {
      functionName: 'CustomerNotificationLambda',
      runtime: lambda.Runtime.NODEJS_22_X,
      handler: 'customerNotification.handler',
      code: lambda.Code.fromAsset('lambda/customercheck'),
    });

    const decisionLambda = new lambda.Function(this, 'DecisionLambda', {
      functionName: 'DecisionLambda',
      runtime: lambda.Runtime.NODEJS_22_X,
      handler: 'decision.handler',
      code: lambda.Code.fromAsset('lambda/decision'),
    });

    const documentProcessorLambda = new lambda.Function(
      this,
      'DocumentProcessorLambda',
      {
        functionName: 'DocumentProcessorLambda',
        runtime: lambda.Runtime.NODEJS_22_X,
        handler: 'document.handler',
        code: lambda.Code.fromAsset('lambda/document'),
      }
    );

    const validateTask = new tasks.LambdaInvoke(this, "Validate Claim", {
      lambdaFunction: validateLambda,
    });


    validateTask.addRetry({
      maxAttempts: 3,
      interval: cdk.Duration.seconds(5)
    });

    const fraudCheckTask = new tasks.LambdaInvoke(this, "Fraud Check", {
      lambdaFunction: fraudcheckLambda,
    });

    const policyCheckTask = new tasks.LambdaInvoke(this, "Policy Check", {
      lambdaFunction: policyCheckLambda,
    });

    const customerNotificationTask = new tasks.LambdaInvoke(this, "Customer Notification", {
      lambdaFunction: customerNotificationLambda,
    });

    const decisionTask = new tasks.LambdaInvoke(this, "Make Decision", {
      lambdaFunction: decisionLambda,
    });

    const documentTask = new tasks.LambdaInvoke(
      this,
      'Process Document',
      {
        lambdaFunction: documentProcessorLambda,
      }
    );


    const amountCheck = new sfn.Choice(this, "Amount Valid ?");

    const parallelChecks = new sfn.Parallel(this, "Parallel Checks");

    parallelChecks.branch(fraudCheckTask);
    parallelChecks.branch(policyCheckTask);
    parallelChecks.branch(customerNotificationTask);

    const rejectState = new sfn.Fail(this, "Reject Claim", {
      cause: 'Invalid Amount'
    });

    amountCheck.when(
      sfn.Condition.numberGreaterThan('$.amount', 0), parallelChecks
    );

    amountCheck.otherwise(rejectState);

    const map =
      new sfn.Map(
        this,
        "Process Documents"
      );

    map.itemProcessor(
      documentTask
    );


    const saveClaim = new tasks.DynamoPutItem(this, 'Save Claim', {
      table: claimsTable,

      item: {
        claimId: tasks.DynamoAttributeValue.fromString(
          sfn.JsonPath.stringAt('$.claimId')
        ),

        amount: tasks.DynamoAttributeValue.fromNumber(
          sfn.JsonPath.numberAt('$.amount')
        ),
      },
    });

    const failureTask = new tasks.SqsSendMessage(this, 'Send To DLQ', {
      queue: dlq,
      messageBody: sfn.TaskInput.fromJsonPathAt('$'),
    });


    validateTask.addCatch(
      failureTask
    );


    const definition =
      validateTask
        .next(amountCheck);


    new sfn.StateMachine(
      this,
      "InsuranceWorkflow",
      {
        definition
      }
    );


  }



}
