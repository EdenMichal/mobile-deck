/** Turn a Foundry Roll's terms into the dice and modifier steps the result overlay shows.
 * Pure: reads plain term fields only, so it is unit tested without Foundry.
 *
 * A Roll keeps the sign in its own operator term: "1d20 + 1 - 2" is
 * [Die, "+", 1, "-", 2]. Each number takes the sign of the operator before it,
 * so an exhaustion penalty shows as -2, not +2. */

const MAX_STEPS = 12;

export function rollBreakdown(roll) {
  let terms = [];
  try {
    terms = Array.from(roll?.terms ?? roll?._terms ?? roll?.dice ?? roll?._dice ?? []);
  } catch {
    terms = [];
  }
  const breakdown = [];
  let sign = 1;
  for (const term of terms) {
    const operator = operatorOf(term);
    if (operator) {
      // Multiplication or division can't be shown as a list of added steps;
      // the overlay falls back to the plain formula.
      if (operator !== "+" && operator !== "-") return [];
      sign = operator === "-" ? -sign : sign;
      continue;
    }
    const faces = Number(term?.faces);
    if (faces > 0) {
      for (const value of dieValues(term)) breakdown.push(dieStep(term, faces, value, sign < 0));
    } else {
      const value = numericValue(term);
      if (Number.isFinite(value)) {
        const signed = sign * value;
        breakdown.push({ kind: "modifier", label: `${signed >= 0 ? "+" : ""}${signed}` });
      }
    }
    sign = 1;
  }
  return breakdown.slice(0, MAX_STEPS);
}

// "+", "-", "*" or "/" for an operator term, otherwise "".
function operatorOf(term) {
  if (typeof term?.operator === "string" && term.operator.trim()) return term.operator.trim();
  const formula = String(term?.formula ?? "").trim();
  return /^[-+*/%]$/u.test(formula) ? formula : "";
}

// The kept results of a die term, or its total when results are unavailable.
function dieValues(term) {
  let results = [];
  try {
    results = Array.from(term?.results ?? term?._results ?? []);
  } catch {
    results = [];
  }
  if (!results.length) {
    const total = Number(term?.total ?? term?._total);
    return Number.isFinite(total) ? [total] : [];
  }
  return results
    .filter(result => !(result && typeof result === "object" && (result.active === false || result.discarded || result.rerolled)))
    .map(result => Number(result && typeof result === "object" ? result.result : result))
    .filter(Number.isFinite);
}

function dieStep(term, faces, value, negative) {
  const count = Number(term?.number ?? term?._number);
  return { kind: "die", label: `${count > 1 ? count : ""}d${faces}`, value, ...(negative ? { negative: true } : {}) };
}

// A plain number term; flavor text such as "2[exhaustion]" is ignored.
function numericValue(term) {
  if (typeof term?.number === "number" && !("faces" in (term ?? {}))) return term.number;
  const formula = String(term?.formula ?? "").replace(/\[[^\]]*\]/gu, "").trim();
  if (!/^[+-]?\d+(?:\.\d+)?$/u.test(formula)) return NaN;
  return Number(term?.total ?? formula);
}
