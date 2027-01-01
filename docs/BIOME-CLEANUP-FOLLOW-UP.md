# Biome cleanup follow-up

The v2.1.1 release commit used an explicitly authorized hook exception because the staged Biome check reported a substantial backlog. The release validation and build checks ran separately.

## Scope

- [ ] Capture a fresh `biome check` baseline and group diagnostics by rule and file.
- [ ] Address unsafe type assertions and dictionary types in the affected contracts and services.
- [ ] Review UI text, accessibility, and test diagnostics in the Projects and Boss Bot surfaces.
- [ ] Apply fixes in small groups and run the relevant typechecks and tests.
- [ ] Verify the normal staged hook passes without an exception.

The release audit found 405 diagnostics in formatted original files and 469 in the staged release, including warnings. These counts are limited to the audited files and can change as code is updated.

## Findings for review

- `CreateProjectDialog.tsx` triggers `useKeyWithClickEvents` on the dialog backdrop. The dialog registers a window Escape handler. Review keyboard interaction and the lint warning together.
- `LocalPermissionsPicker.tsx` triggers `useSemanticElements` for a custom radio control. Review native radio semantics and keyboard navigation.
- Boss Bot dashboard UI text triggers the hardcoded UI text rule. Review translation coverage.
- Unsafe type assertions and non-null assertions appear across the affected contracts, services and tests. Review runtime validation at external boundaries.
