import type { SwarmTeamPreset } from "@spark/contracts/team-protocol/spark-features-v1";

export const SWARM_TEAM_PRESETS: readonly SwarmTeamPreset[] = [
  {
    id: "engineering-pod",
    name: "Engineering Pod",
    tagline: "Architect, Implementer, and QA Verifier collaborating in parallel.",
    parallelLimit: 3,
    roles: [
      {
        name: "Architect",
        role: "Lead",
        instructions: "Break down requirements, define interfaces, delegate implementation, and review final diffs.",
        modelTier: "deep-reasoning",
      },
      {
        name: "Builder",
        role: "Member",
        instructions: "Implement clean, minimal changes matching the Architect's spec without duplicating existing helpers.",
        modelTier: "coding",
      },
      {
        name: "Verifier",
        role: "Member",
        instructions: "Run typechecks, unit tests, and inspect git diffs to catch regressions before sign-off.",
        modelTier: "coding",
      },
    ],
  },
  {
    id: "research-brief",
    name: "Research & Brief",
    tagline: "Dual researchers gather evidence while Editor synthesizes a structured brief.",
    parallelLimit: 3,
    roles: [
      {
        name: "Explorer",
        role: "Member",
        instructions: "Search local files and knowledge collections for primary sources and citations.",
        modelTier: "fast",
      },
      {
        name: "Analyst",
        role: "Member",
        instructions: "Compare conflicting findings, quantify risks, and validate assumptions.",
        modelTier: "deep-reasoning",
      },
      {
        name: "Editor",
        role: "Lead",
        instructions: "Synthesize inputs from Explorer and Analyst into a concise executive memo.",
        modelTier: "coding",
      },
    ],
  },
  {
    id: "support-triage",
    name: "Customer & Email Triage",
    tagline: "Triage inbound mail/tickets, draft replies, and flag urgent CRM renewals.",
    parallelLimit: 2,
    roles: [
      {
        name: "Triager",
        role: "Lead",
        instructions: "Classify inbound messages into urgent, reply-needed, or fyi and route blockers.",
        modelTier: "fast",
      },
      {
        name: "Responder",
        role: "Member",
        instructions: "Draft concise, accurate follow-up replies using attached knowledge collections and CRM context.",
        modelTier: "coding",
      },
    ],
  },
];
