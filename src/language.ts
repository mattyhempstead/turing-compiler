import { parser } from '@lezer/python';
import type { SyntaxNode } from '@lezer/common';

export type Expr =
  | { kind: 'num'; value: bigint }
  | { kind: 'var'; name: string }
  | { kind: 'sum'; left: Expr; right: Expr; sign: 1 | -1 };
export type Comparison = '==' | '!=' | '<' | '<=' | '>' | '>=';
export type Test = { left: Expr; op: Comparison; right: Expr };
export type Statement = { line: number } & (
  | { kind: 'set'; name: string; op: '=' | '+=' | '-='; expr: Expr }
  | { kind: 'if'; arms: { line: number; test: Test; body: Statement[] }[]; otherwise: Statement[] }
  | { kind: 'while'; test: Test; body: Statement[] }
  | { kind: 'for'; name: string; stop: Expr; body: Statement[] }
  | { kind: 'pass' }
);
export type Program = { parameter: string; body: Statement[]; result: Expr; returnLine: number };

export class SourceError extends Error {
  line: number;
  constructor(line: number, message: string) {
    super(message);
    this.line = line;
  }
}

function children(node: SyntaxNode): SyntaxNode[] {
  const items: SyntaxNode[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name !== 'Comment') items.push(child);
  }
  return items;
}

export function parseProgram(source: string): Program {
  const tree = parser.parse(source);
  const starts = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === '\n') starts.push(i + 1);
  function line(node: SyntaxNode): number {
    let lo = 0, hi = starts.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (starts[mid] <= node.from) lo = mid;
      else hi = mid;
    }
    return lo + 1;
  }
  const text = (n: SyntaxNode) => source.slice(n.from, n.to);
  function fail(n: SyntaxNode, message: string): never { throw new SourceError(line(n), message); }
  tree.iterate({ enter(node) {
    if (node.type.isError) fail(node.node, 'Check the Python syntax and indentation here.');
  } });

  function expression(n: SyntaxNode, known: Set<string>): Expr {
    const parts = children(n);
    switch (n.name) {
      case 'VariableName': {
        const name = text(n);
        if (!known.has(name)) fail(n, `Assign “${name}” on every path before reading it.`);
        return { kind: 'var', name };
      }
      case 'Number': {
        if (!/^(0(?:_?0)*|[1-9](?:_?\d)*)$/.test(text(n))) fail(n, 'Use a decimal integer here.');
        return { kind: 'num', value: BigInt(text(n).replaceAll('_', '')) };
      }
      case 'ParenthesizedExpression':
        if (parts.length === 3) return expression(parts[1], known);
        break;
      case 'UnaryExpression':
        if (parts.length === 2 && ['+', '-'].includes(text(parts[0]))) {
          const value = expression(parts[1], known);
          if (text(parts[0]) === '+') return value;
          if (value.kind === 'num') return { kind: 'num', value: -value.value };
          return { kind: 'sum', left: { kind: 'num', value: 0n }, right: value, sign: -1 };
        }
        break;
      case 'BinaryExpression':
        if (parts.length === 3 && ['+', '-'].includes(text(parts[1]))) {
          return { kind: 'sum', left: expression(parts[0], known), right: expression(parts[2], known),
            sign: text(parts[1]) === '+' ? 1 : -1 };
        }
    }
    return fail(n, 'Use integer variables, addition, subtraction, or parentheses in this expression.');
  }

  function condition(n: SyntaxNode, known: Set<string>): Test {
    const p = children(n);
    if (n.name === 'Boolean') return { left: { kind: 'num', value: text(n) === 'True' ? 1n : 0n }, op: '!=', right: { kind: 'num', value: 0n } };
    if (n.name === 'ParenthesizedExpression' && p.length === 3) return condition(p[1], known);
    if (n.name === 'BinaryExpression' && p.length === 3 &&
        ['==', '!=', '<', '<=', '>', '>='].includes(text(p[1]))) {
      return { left: expression(p[0], known), op: text(p[1]) as Comparison, right: expression(p[2], known) };
    }
    return { left: expression(n, known), op: '!=', right: { kind: 'num', value: 0n } };
  }

  function block(n: SyntaxNode): SyntaxNode[] {
    const stmts = children(n).slice(1);
    if (!stmts.length) fail(n, 'Add a statement inside this block, or use pass.');
    const firstLine = line(stmts[0]);
    const column = (s: SyntaxNode) => source.slice(starts[line(s) - 1], s.from).replaceAll('\t', '        ').length;
    if (firstLine !== line(n)) {
      const parentStart = source.slice(starts[line(n) - 1], n.from).match(/^[ \t]*/)?.[0] ?? '';
      if (column(stmts[0]) <= parentStart.replaceAll('\t', '        ').length) fail(stmts[0], 'Indent the body of this block.');
      for (const stmt of stmts) {
        if (column(stmt) !== column(stmts[0])) fail(stmt, 'Use consistent indentation within this block.');
      }
    }
    return stmts;
  }

  function statement(n: SyntaxNode, known: Set<string>): Statement {
    const p = children(n);
    const at = line(n);
    if (n.name === 'AssignStatement' || n.name === 'UpdateStatement') {
      if (p.length !== 3 || p[0].name !== 'VariableName' || !['=', '+=', '-='].includes(text(p[1]))) {
        fail(n, 'Assign a single variable with =, +=, or -=.');
      }
      const name = text(p[0]);
      if (text(p[1]) !== '=' && !known.has(name)) fail(n, `Assign “${name}” before updating it.`);
      const expr = expression(p[2], known);
      known.add(name);
      return { kind: 'set', line: at, name, op: text(p[1]) as '=' | '+=' | '-=', expr };
    }
    if (n.name === 'IfStatement') {
      const arms = [];
      let otherwise: Statement[] = [];
      const ends: Set<string>[] = [];
      for (let i = 0; i < p.length;) {
        const branchNames = new Set(known);
        ends.push(branchNames);
        if (p[i].name === 'else') {
          otherwise = block(p[i + 1]).map(s => statement(s, branchNames));
          i += 2;
        } else {
          arms.push({ line: line(p[i]), test: condition(p[i + 1], known),
            body: block(p[i + 2]).map(s => statement(s, branchNames)) });
          i += 3;
        }
      }
      if (!otherwise.length) ends.push(new Set(known));
      for (const name of ends[0]) if (ends.every(scope => scope.has(name))) known.add(name);
      return { kind: 'if', line: at, arms, otherwise };
    }
    if (n.name === 'WhileStatement' && p.length === 3) {
      const scope = new Set(known);
      return { kind: 'while', line: at, test: condition(p[1], known), body: block(p[2]).map(s => statement(s, scope)) };
    }
    if (n.name === 'ForStatement' && p.length === 5 && p[1].name === 'VariableName' && p[3].name === 'CallExpression') {
      const [callee, args] = children(p[3]);
      const argv = children(args);
      if (text(callee) !== 'range' || rangeIsLocal || argv.length !== 3) fail(n, 'Use the built-in range with one stop value.');
      const name = text(p[1]);
      const scope = new Set(known).add(name);
      return { kind: 'for', line: at, name, stop: expression(argv[1], known), body: block(p[4]).map(s => statement(s, scope)) };
    }
    if (n.name === 'PassStatement') return { kind: 'pass', line: at };
    if (n.name === 'ReturnStatement') fail(n, 'Put the return at the end of main.');
    return fail(n, 'This statement is outside the supported Python subset. Open the language guide for examples.');
  }

  const forms = children(tree.topNode);
  if (forms.length !== 1 || forms[0].name !== 'FunctionDefinition') {
    fail(forms[1] ?? forms[0] ?? tree.topNode, 'Write one function: def main(n):');
  }
  const fn = children(forms[0]);
  if (fn.length !== 4 || fn[0].name !== 'def' || text(fn[1]) !== 'main' || fn[2].name !== 'ParamList') {
    fail(forms[0], 'Use def main(n): with one integer parameter.');
  }
  const params = children(fn[2]);
  if (params.length !== 3 || params[1].name !== 'VariableName') fail(fn[2], 'main takes one integer parameter.');
  const parameter = text(params[1]);
  let rangeIsLocal = parameter === 'range';
  tree.iterate({ enter(ref) {
    if (ref.name === 'AssignStatement' || ref.name === 'UpdateStatement' || ref.name === 'ForStatement') {
      const target = ref.node.getChild('VariableName');
      if (target && text(target) === 'range') rangeIsLocal = true;
    }
  } });
  const known = new Set([parameter]);
  const nodes = block(fn[3]);
  const last = nodes.pop()!;
  if (last.name !== 'ReturnStatement' || children(last).length !== 2) fail(last, 'End main with return and an integer expression.');
  const body = nodes.map(n => statement(n, known));
  return { parameter, body, result: expression(children(last)[1], known), returnLine: line(last) };
}
