function formatPercent(ratio) {
  return `${(Number(ratio || 0) * 100).toFixed(1)}%`;
}

function formatUsd(amount) {
  return `$${Number(amount || 0).toFixed(4)}`;
}

function escapeCell(value) {
  return String(value ?? '').replaceAll('|', '\\|').replace(/\s*\n\s*/g, ' ').trim();
}

export class ReportWriter {
  render({ selfChecks, usage, decisions = {}, facts = {}, measures = {} }) {
    const evidenceById = new Map((facts?.evidence || []).map((entry) => [entry.id, entry]));
    const measuresById = new Map((measures?.candidates || []).map((entry) => [entry.candidateId, entry]));

    const lines = [
      '# Decide report',
      '',
      '## Self-checks',
      '',
      '| Check | Result | Detail |',
      '|---|---|---|',
      `| Validation | ${selfChecks.validation.allValid ? 'Pass' : 'Fail'} | ${selfChecks.validation.validSchemas}/${selfChecks.validation.totalSchemas} schemas, ${selfChecks.validation.validDocuments}/${selfChecks.validation.totalDocuments} documents |`,
      `| Value parity | ${formatPercent(selfChecks.valueParity.parityRate)} | ${selfChecks.valueParity.matchedValues}/${selfChecks.valueParity.totalValues} values found on source pages |`,
      `| Fill rate | ${selfChecks.fillRate.missingRequiredCount === 0 ? 'No required gaps' : `${selfChecks.fillRate.missingRequiredCount} missing required`} | Measured across ${Object.keys(selfChecks.fillRate.byType).length} type(s) |`,
      `| Generic names | ${selfChecks.genericNames.genericCount}/${selfChecks.genericNames.totalNames} | Target is 0 (${formatPercent(selfChecks.genericNames.genericRate)}) |`,
      `| Coverage | ${formatPercent(selfChecks.coverage.rate)} | ${selfChecks.coverage.coveredUnits}/${selfChecks.coverage.totalUnits} units covered by a classification |`,
      `| Evaluator agreement | ${formatPercent(selfChecks.evaluatorAgreement.firstRoundRate)} | ${selfChecks.evaluatorAgreement.firstRoundAccepted}/${selfChecks.evaluatorAgreement.totalCandidates} accepted in round 1 |`,
      `| Flags | ${selfChecks.flags.total} | ${selfChecks.flags.unsureCount} unsure, ${selfChecks.flags.conflictCount} conflict, ${selfChecks.flags.rejectedFallbackCount} fallback |`,
      '',
    ];

    lines.push(...this.renderClassificationsSummary(decisions));
    lines.push(...this.renderCandidateDecisions(decisions, evidenceById, measuresById));
    lines.push(...this.renderFlagsSection(selfChecks.flags.items));
    lines.push(...this.renderLossesSection(selfChecks.losses));
    lines.push(...this.renderExcludedFieldsSection(selfChecks.excludedFields));
    lines.push(...this.renderParityMismatchesSection(selfChecks.valueParity.mismatches));
    lines.push(...this.renderUsageSection(usage));

    return `${lines.join('\n').trimEnd()}\n`;
  }

  renderClassificationsSummary(decisions) {
    const candidates = decisions?.candidates || [];
    if (candidates.length === 0) {
      return [];
    }
    const lines = [
      '## Classifications',
      '',
      '| Candidate | Classification | Deciding rule | Confidence | Signal layers |',
      '|---|---|---|---|---|',
    ];
    for (const candidate of candidates) {
      const layers = (candidate.signalLayers || []).join(', ') || 'none';
      lines.push(
        `| ${escapeCell(candidate.candidateId)} | ${escapeCell(candidate.classification)} | ${escapeCell(candidate.decidingRule || '')} | ${escapeCell(candidate.confidence?.classification || 'low')} | ${escapeCell(layers)} |`,
      );
    }
    lines.push('');
    return lines;
  }

  renderCandidateDecisions(decisions, evidenceById, measuresById) {
    const candidates = decisions?.candidates || [];
    if (candidates.length === 0) {
      return [];
    }
    const lines = ['## Candidate decisions', ''];
    for (const candidate of candidates) {
      const layers = (candidate.signalLayers || []).join(', ') || 'none';
      lines.push(
        `### ${candidate.candidateId}`,
        '',
        `- **Classification**: \`${candidate.classification}\` (deciding rule: \`${candidate.decidingRule || 'none'}\`, confidence: \`${candidate.confidence?.classification || 'low'}\`, layers: ${layers})`,
        `- **Summary**: ${candidate.reason || 'No summary recorded.'}`,
        '',
      );
      lines.push(...this.renderRuleTrace(candidate.ruleTrace || []));
      lines.push(...this.renderResolvedEvidence(candidate, evidenceById));
      lines.push(...this.renderRejectedAlternatives(candidate));
      lines.push(...this.renderSlotsDecisionTable(candidate, measuresById.get(candidate.candidateId)));
      lines.push(...this.renderEvaluatorRounds(candidate.evaluation));
    }
    return lines;
  }

  renderRuleTrace(ruleTrace) {
    if (ruleTrace.length === 0) {
      return [];
    }
    const lines = [
      '#### Rule check chain',
      '',
      '| Rule | Result | Reason |',
      '|---|---|---|',
    ];
    for (const step of ruleTrace) {
      const resultLabel = step.passed ? 'Pass' : `Fail (${step.classification || 'rejected'})`;
      lines.push(`| ${escapeCell(step.ruleName)} | ${escapeCell(resultLabel)} | ${escapeCell(step.reason)} |`);
    }
    lines.push('');
    return lines;
  }

  collectCandidateEvidenceIds(candidate) {
    const ids = new Set();
    for (const answer of Object.values(candidate.answers || {})) {
      for (const id of answer?.evidenceIds || []) {
        ids.add(id);
      }
    }
    for (const field of candidate.fields || []) {
      for (const id of field?.evidenceIds || []) {
        ids.add(id);
      }
    }
    for (const step of candidate.ruleTrace || []) {
      for (const id of step?.evidenceIds || []) {
        ids.add(id);
      }
    }
    return [...ids];
  }

  renderResolvedEvidence(candidate, evidenceById) {
    const evidenceIds = this.collectCandidateEvidenceIds(candidate);
    if (evidenceIds.length === 0) {
      return [];
    }
    const lines = [
      '#### Evidence',
      '',
      '| Layer | Page | DOM path | Observation |',
      '|---|---|---|---|',
    ];
    for (const id of evidenceIds) {
      const record = evidenceById.get(id);
      if (record === undefined) {
        lines.push(`| unknown | | | Unresolved reference (${escapeCell(id)}) |`);
        continue;
      }
      const observation = [record.value, record.detail].filter(Boolean).join(' — ');
      lines.push(
        `| ${escapeCell(record.layer || 'unknown')} | ${escapeCell(record.pageSlug || '')} | ${escapeCell(record.domPath || '')} | ${escapeCell(observation)} |`,
      );
    }
    lines.push('');
    return lines;
  }

  renderRejectedAlternatives(candidate) {
    const rows = [];
    for (const [question, alternatives] of Object.entries(candidate.alternatives || {})) {
      for (const alternative of alternatives || []) {
        rows.push({
          question,
          choice: alternative.choice || '',
          reasonAgainst: alternative.reasonAgainst || '',
        });
      }
    }
    if (rows.length === 0) {
      return [];
    }
    const lines = [
      '#### Rejected alternatives',
      '',
      '| Question | Alternative | Reason against |',
      '|---|---|---|',
    ];
    for (const row of rows) {
      lines.push(`| ${escapeCell(row.question)} | ${escapeCell(row.choice)} | ${escapeCell(row.reasonAgainst)} |`);
    }
    lines.push('');
    return lines;
  }

  renderSlotsDecisionTable(candidate, candidateMeasures) {
    const measuredSlots = candidateMeasures?.slots || [];
    if (measuredSlots.length === 0) {
      return [];
    }
    const fieldBySlotId = new Map(
      (candidate.fields || []).map((field) => [field.slotId || field.key, field]),
    );
    const excludedByFieldKey = new Map(
      (candidate.excludedFields || []).map((entry) => [entry.fieldName, entry]),
    );

    const lines = [
      '#### Promoted and skipped slots',
      '',
      '| Slot | Role | Fill rate | Status | Reason |',
      '|---|---|---|---|---|',
    ];
    for (const slot of measuredSlots) {
      const mappedField = fieldBySlotId.get(slot.slotId);
      let status = 'Skipped';
      let reason = slot.varies ? 'Not mapped to a schema field' : 'Static value across items';
      if (mappedField !== undefined) {
        const excluded = excludedByFieldKey.get(mappedField.key);
        if (excluded !== undefined) {
          status = `Excluded (${mappedField.key})`;
          reason = excluded.reason || 'Excluded by field rule';
        } else {
          status = `Promoted -> ${mappedField.key} (${mappedField.kind})`;
          reason = mappedField.required ? 'Required field (100% fill)' : 'Optional field';
        }
      }
      lines.push(
        `| ${escapeCell(slot.slotId)} | ${escapeCell(slot.role)} | ${formatPercent(slot.fillRate)} | ${escapeCell(status)} | ${escapeCell(reason)} |`,
      );
    }
    lines.push('');
    return lines;
  }

  renderEvaluatorRounds(evaluation) {
    const rounds = Array.isArray(evaluation?.rounds) && evaluation.rounds.length > 0
      ? evaluation.rounds
      : (evaluation
        ? [{
          round: evaluation.reworkRounds || 0,
          accepted: evaluation.accepted !== false,
          rejectedAnswers: evaluation.rejectedAnswers || [],
        }]
        : []);
    if (rounds.length === 0) {
      return [];
    }
    const lines = [
      '#### Evaluator history',
      '',
      '| Round | Accepted | Notes |',
      '|---|---|---|',
    ];
    for (const entry of rounds) {
      const rejections = (entry.rejectedAnswers || [])
        .map((item) => `${item.question}: ${item.reason}`)
        .join(', ');
      const notes = [entry.reworkChanges, rejections].filter(Boolean).join(' | ') || 'Accepted without rework';
      lines.push(`| ${entry.round} | ${entry.accepted ? 'Yes' : 'No'} | ${escapeCell(notes)} |`);
    }
    lines.push('');
    return lines;
  }

  renderFlagsSection(flagItems) {
    const lines = ['## Flags', ''];
    if (flagItems.length === 0) {
      lines.push('No flags recorded.', '');
      return lines;
    }
    lines.push('| Candidate | Kind | Detail |', '|---|---|---|');
    for (const flag of flagItems) {
      lines.push(`| ${escapeCell(flag.candidateId)} | ${escapeCell(flag.kind)} | ${escapeCell(flag.detail || '')} |`);
    }
    lines.push('');
    return lines;
  }

  renderLossesSection(losses) {
    const lines = ['## Content losses', ''];
    if (losses.length === 0) {
      lines.push('No content losses recorded.', '');
      return lines;
    }
    lines.push('| Schema | Document | Kind | Summary |', '|---|---|---|---|');
    for (const loss of losses) {
      lines.push(`| ${escapeCell(loss.schemaName)} | ${escapeCell(loss.documentName)} | ${escapeCell(loss.kind)} | ${escapeCell(loss.summary || '')} |`);
    }
    lines.push('');
    return lines;
  }

  renderExcludedFieldsSection(excludedFields) {
    const lines = ['## Excluded fields', ''];
    if (excludedFields.length === 0) {
      lines.push('No fields excluded.', '');
      return lines;
    }
    lines.push('| Candidate | Field | Reason |', '|---|---|---|');
    for (const entry of excludedFields) {
      lines.push(`| ${escapeCell(entry.candidateId)} | ${escapeCell(entry.fieldName)} | ${escapeCell(entry.reason || '')} |`);
    }
    lines.push('');
    return lines;
  }

  renderParityMismatchesSection(mismatches) {
    if (mismatches.length === 0) {
      return [];
    }
    const lines = [
      '## Value parity mismatches',
      '',
      '| Document | Field | Source page | Value |',
      '|---|---|---|---|',
    ];
    for (const mismatch of mismatches) {
      lines.push(`| ${escapeCell(mismatch.documentKey)} | ${escapeCell(mismatch.fieldKey)} | ${escapeCell(mismatch.sourcePageSlug || '')} | ${escapeCell(mismatch.value)} |`);
    }
    lines.push('');
    return lines;
  }

  renderUsageSection(usage) {
    const lines = [
      '## AI usage and duration',
      '',
      '| Answerer | Calls | Input tokens | Output tokens | Cost (USD) | Duration (ms) |',
      '|---|---|---|---|---|---|',
    ];
    for (const [answerer, stats] of Object.entries(usage?.byAnswerer || {})) {
      lines.push(
        `| ${escapeCell(answerer)} | ${stats.calls} | ${stats.inputTokens} | ${stats.outputTokens} | ${formatUsd(stats.costUsd)} | ${stats.durationMs} |`,
      );
    }
    const totals = usage?.totals || { calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, durationMs: 0 };
    lines.push(
      `| **Total** | **${totals.calls}** | **${totals.inputTokens}** | **${totals.outputTokens}** | **${formatUsd(totals.costUsd)}** | **${totals.durationMs}** |`,
      '',
    );
    return lines;
  }
}

export function renderDecideReport(input) {
  return new ReportWriter().render(input);
}
