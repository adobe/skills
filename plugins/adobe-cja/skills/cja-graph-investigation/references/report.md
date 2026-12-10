# Reporting guidance

Return a concise text or Markdown report; quote data as data and do not emit
active HTML from tool output.

## Scope and CJA observations

List data view, metric identifiers, periods, timezone, filters, and sources.
Give measured current and prior values with units and absolute change;
relative change is undefined for a zero prior denominator. Disclose partial
periods and report errors. Do not make up report values or substitute graph
observations for CJA totals.

## Graph context

Show the snapshot ID, capture time, mapping source, and relevant dependency
statements, preserving their direction and original predicates. Label
truncated or historical evidence. If graph evidence is unavailable, say so
and continue with a CJA-only investigation.

## Hypotheses and next checks

Separate measured observations, graph-supported relationships and hypotheses.
Configuration dependency is not a causal mechanism by itself. For example,
a dataset being linked to a schema does not show that a schema change caused
a conversion decline. Recommend checking the actual change history, ingestion
health and comparable segmented CJA reports. Do not infer person-level paths
from aggregate counts.

No persistence, external sharing, campaign activation, or configuration changes.
