import { containsUnknown, divisors, structuralKey, unwrap } from './ast.js';

const trim = values => {
  while (values.length > 1 && values.at(-1) === 0n) values.pop();
  return values;
};
const add = (a, b, sign = 1n) => trim(Array.from({ length: Math.max(a.length, b.length) },
  (_, i) => (a[i] ?? 0n) + sign * (b[i] ?? 0n)));
function multiply(a, b) {
  const result = Array(a.length + b.length - 1).fill(0n);
  a.forEach((v, i) => b.forEach((w, j) => { result[i + j] += v * w; }));
  return trim(result);
}
const zero = polynomial => polynomial.length === 1 && polynomial[0] === 0n;
const evaluate = (polynomial, x) => polynomial.reduceRight((value, coefficient) => value * x + coefficient, 0n);
export function rational(node) {
  if (node.kind === 'number') return [[BigInt(node.value)], [1n]];
  if (node.kind === 'unknown') return [[0n, 1n], [1n]];
  if (node.kind === 'group') return rational(node.inner);
  const additive = node.kind === 'sum';
  let numerator = [additive ? 0n : 1n];
  let denominator = [1n];
  for (const {op, node: child} of node.parts) {
    const [n, d] = rational(child);
    if (additive) {
      numerator = add(multiply(numerator, d), multiply(n, denominator), op === '-' ? -1n : 1n);
      denominator = multiply(denominator, d);
    } else {
      numerator = multiply(numerator, op === '/' ? d : n);
      denominator = multiply(denominator, op === '/' ? n : d);
    }
  }
  return [numerator, denominator];
}
export function verifyProblem(eq, solution) {
  const x = BigInt(solution);
  if (x <= 0n) return false;
  const [ln, ld] = rational(eq.left);
  const [rn, rd] = rational(eq.right);
  const difference = add(multiply(ln, rd), multiply(rn, ld), -1n);
  return difference.length === 2 && evaluate(difference, x) === 0n
    && [ld, rd].every(p => evaluate(p, x) !== 0n)
    && [...eq.guards, ...divisors(eq.left, eq.right)].every(node => {
      const [n, d] = rational(node);
      return evaluate(n, x) !== 0n && evaluate(d, x) !== 0n;
    });
}
export function certainlyNonzero(node, guards) {
  if (!containsUnknown(node)) {
    const [n, d] = rational(node);
    return !zero(n) && !zero(d);
  }
  const key = structuralKey(node);
  function impliesNonzero(guard) {
    const plain = unwrap(guard);
    return structuralKey(plain) === key ||
      (plain.kind === 'product' && plain.parts.some(part => impliesNonzero(part.node)));
  }
  const plain = unwrap(node);
  return guards.some(impliesNonzero) ||
    (plain.kind === 'product' && plain.parts.every(part => certainlyNonzero(part.node, guards)));
}
export function validDivisors(eq) {
  return divisors(eq.left, eq.right).every(node => {
    const [n, d] = rational(node);
    return !zero(n) && !zero(d);
  });
}