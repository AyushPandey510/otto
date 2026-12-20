# One image for all three Lambda functions (api, worker, sweep); the template picks the handler.
# Native deps (lxml, pydantic-core) make a container image simpler than a zip package.
FROM public.ecr.aws/lambda/python:3.13
COPY requirements.txt requirements-lambda.txt ./
RUN pip install --no-cache-dir -r requirements-lambda.txt
COPY linkvault ${LAMBDA_TASK_ROOT}/linkvault
RUN chmod -R a+rX ${LAMBDA_TASK_ROOT}/linkvault
CMD ["linkvault.lambda_handlers.api"]
