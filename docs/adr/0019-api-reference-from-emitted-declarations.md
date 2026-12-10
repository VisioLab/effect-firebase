# The API reference is read from emitted declarations

The website's API reference (`apps/website/src/api/`) is generated from the packages themselves rather than written by hand or produced by a documentation tool. Each package's public modules are compiled to declaration files in memory, and a module's page is built from its declaration file: an export's JSDoc gives its description and tags, and its declaration is its signature, so the signature reads exactly as a consumer's editor shows it. That is why the JSDoc conventions in `AGENTS.md` matter: the JSDoc is the reference.

- Declaration emit ignores type errors (`readPackage`), since type errors do not stop it and the packages' own checks guard them.
- The module's own comment opens the file. `readModule` takes a leading comment above an import as the module's; above a declaration, only when that declaration has a comment of its own after it.
- A re-export is documented where it is re-exported, and declared where it comes from.
- A class that extends a base the compiler declared beside it, such as the `FirestoreError_base` of a `Schema.TaggedError`, is printed after that base, which is where its fields are (`printDeclaration`).
- Signatures are wrapped to the width of the page's code blocks: 80 columns, 82 for members, which lose two spaces of indent (`formatSignature`).
- Rendered Markdown keeps its code blocks apart, so the page renders them the way it renders every other code block.
- Package paths resolve against the working directory, which is the website's own: `astro dev` and `astro build` both run from there (`packages.ts`).
- An API is marked unreleased when its `@since` is above the package's version. Changesets bumps that version only in a release's version PR, so on `main` it is the version on the registry.

The content loaders read the packages, and `astro check` runs them, which is why the repo's `check` task that runs `astro check` is not cached (ADR 0020).
