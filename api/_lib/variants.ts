// Candidate rewordings of judge questions, tried with GET /api/judge?probe=…&v=<key> on preview
// deployments only (the app always uses JUDGE.questions). Fold the one that works into
// src/config.ts. Empty while nothing is being tried.
import type { JudgeQuestion } from '../../src/config.js';

export const JUDGE_VARIANTS: Record<string, Record<string, JudgeQuestion>> = {};
