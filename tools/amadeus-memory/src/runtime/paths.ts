// Package-relative paths survive both source execution and bundled Host entries.
// Node resolves the package import in the enclosing package scope; never cwd.
export const packageRoot=new URL('.',import.meta.resolve('#amadeus/package'));
