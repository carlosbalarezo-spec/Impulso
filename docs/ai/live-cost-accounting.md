# Live cost accounting

P3-AI-002 uses integer micro-USD values. No floating-point currency is stored
for authorization or reconciliation.

Each real gateway call persists a safe audit row with provider/model/protocol,
requested and effective normalized reasoning, provider-specific reasoning
policy, attempts and repairs, schema/evidence rejection counts, timing stages,
usage categories, pricing state/source/effective time, and final status. It
does not persist the prompt, model output, credential identifier, or secret.

## Usage categories

Local accounting input/output/total tokens are always kept separate from
provider-reported categories. Provider input, output, total, cached input, and
reasoning tokens are nullable. A missing category is reported as `not reported`;
partial availability is reported as `partial`. It is never inferred from a
different provider field.

Configured pricing produces an estimate:

```text
ceil(input_tokens × input_micros_per_million / 1,000,000)
+ ceil(output_tokens × output_micros_per_million / 1,000,000)
```

Provider-reported billing, when available, is recorded separately. Reconciled
cost prefers provider-reported cost and otherwise uses the estimate. Unknown or
stale pricing remains visibly unknown/stale and requires explicit user
acknowledgement before Lane A or a meaningful live run.

## Safety boundaries

- Lane A maximum output is 128 tokens and maximum call cost is 10,000 micros.
- The Alpha configuration default is a conservative 500,000-micro per-run cap.
- Every node has an explicit node maximum and an additional per-call maximum.
- Known worst-case cost is checked before transmission.
- Actual/reconciled cost is reserved transactionally against node and run
  limits; an overrun stops the graph after the incurred request.
- Repair count is bounded and fallback adds no hidden spend because it is off
  for P3-AI-002.

The run report includes successful/failed calls, retries, first-response schema
validity, repairs, local and provider token categories, estimated/reported/
reconciled micros, pricing state, and median/p95/maximum latency. Technical
metrics do not imply human quality.
