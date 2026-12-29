export interface BehaviorEvalScenario {
  id: string;
  description: string;
  setup: () => Promise<{
    traces: string[];
    facts: Record<string, unknown>;
  }>;
  assert: (result: { traces: string[]; facts: Record<string, unknown> }) => string[];
}

export interface BehaviorEvalReport {
  total: number;
  passed: number;
  failed: number;
  results: Array<{
    id: string;
    ok: boolean;
    failures: string[];
    durationMs: number;
  }>;
}

export async function runBehaviorEvals(scenarios: readonly BehaviorEvalScenario[]): Promise<BehaviorEvalReport> {
  const results: BehaviorEvalReport["results"] = [];
  for (const scenario of scenarios) {
    const started = Date.now();
    try {
      const outcome = await scenario.setup();
      const failures = scenario.assert(outcome);
      results.push({ id: scenario.id, ok: failures.length === 0, failures, durationMs: Date.now() - started });
    } catch (err) {
      results.push({
        id: scenario.id,
        ok: false,
        failures: [err instanceof Error ? err.message : "Scenario threw unexpectedly"],
        durationMs: Date.now() - started,
      });
    }
  }
  const passed = results.filter((r) => r.ok).length;
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    results,
  };
}
