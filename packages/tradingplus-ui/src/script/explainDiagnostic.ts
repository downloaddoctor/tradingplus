const RULES: Array<[RegExp, (m: RegExpExecArray) => string]> = [
  [
    /^Undefined variable "(.+)"$/,
    (m) =>
      'The name "' +
      m[1] +
      '" is used before it is declared. Declare it with var ' +
      m[1] +
      ' = ... or check the spelling.'
  ],
  [
    /^Function "(.+)" is already defined$/,
    (m) => 'Two fn declarations share the name "' + m[1] + '". Rename or remove one.'
  ],
  [
    /^Unknown function "(.+)"$/,
    (m) =>
      '"' +
      m[1] +
      '" is not a built-in or a fn in this script. Check the spelling or declare it with fn.'
  ],
  [
    /^(.+)\(\) takes at most (\d+) argument/,
    (m) => m[1] + '() accepts up to ' + m[2] + ' arguments. Remove the extra ones.'
  ],
  [
    /^(.+)\(\) takes exactly (\d+) argument/,
    (m) => m[1] + '() needs exactly ' + m[2] + ' argument(s). Add or remove arguments to match.'
  ],
  [
    /^(.+)\(\) has no parameter "(.+)"$/,
    (m) => m[1] + '() has no parameter named "' + m[2] + '". Check the parameter names.'
  ],
  [
    /^(.+)\(\) missing argument/,
    (m) => 'A required argument of ' + m[1] + '() was not given. Pass every parameter.'
  ],
  [
    /^"return" outside of a function$/,
    () => 'return only works inside an fn body. Move it into a function or remove it.'
  ],
  [
    /^"(break|continue)" outside of a loop$/,
    (m) => m[1] + ' only works inside for or while. Move it into a loop or remove it.'
  ],
  [
    /^Functions must be declared at top level$/,
    () => 'fn declarations cannot be nested in blocks. Move the function to the top level.'
  ],
  [
    /^Expected "(.+)" (.+) at \d+$|^Expected "(.+)" (.+)$/,
    (m) =>
      'A "' +
      (m[1] || m[3]) +
      '" is missing ' +
      (m[2] || m[4]) +
      '. Check for unbalanced brackets or braces.'
  ],
  [
    /^Unexpected token "(.+)"/,
    (m) =>
      'The token "' +
      m[1] +
      '" is not valid here. Look for a missing operator, comma or bracket just before it.'
  ],
  [
    /^fill\(/,
    () =>
      'fill() joins two plot handles. Store each plot in a variable first (p1 = plot(...)) then fill(p1, p2).'
  ],
  [
    /needs a default/,
    () =>
      'input.* calls need a default value as the first argument, for example input.int(14, "Length").'
  ]
]

/** Plain-English hint for a compiler/parser diagnostic message, or null when no rule matches. */
export function explainDiagnostic(message: string): string | null {
  for (const [re, make] of RULES) {
    const m = re.exec(message)
    if (m) return make(m)
  }
  return null
}
