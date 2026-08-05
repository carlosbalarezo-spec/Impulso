# Canonical And Donor Roles

## Binding Decision

`D:\Impulso` is the only source of truth. `D:\Impulso II` is a read-only donor
snapshot. Convergence means selectively reproducing approved product value in
the canonical bounded contexts; it does not mean merging histories, dual
writing, running two production apps, or preserving donor endpoint semantics.

The canonical dependency direction is:

1. Experience surfaces read authorized query projections.
2. Commands enter versioned graph runs or explicit review resolution services.
3. The Graph Kernel owns execution order, retries, suspension, state commits,
   and terminal status.
4. ReviewTask owns human decision provenance.
5. Domain repositories own versioned profile, knowledge, editorial, production,
   publication, and learning records.
6. Phase 2 persistence owns graph operational durability and visibility.

Donor code may inform terminology, deterministic rules, visual tokens, test
expectations, and interaction design. It cannot become workflow authority.

## Rejected Structures

- No repository inversion: IMPULSO II will not become canonical.
- No dual-write, shared JSON, symlink, package overlay, or runtime import across
  repositories.
- No donor API compatibility layer that can mutate statuses outside a graph.
- No approval represented only by `humanApproved: true` or a status string.
- No direct copy of the dashboard, JSON store, status transition table, package
  manifest, lockfile, or launcher.
- No radial navigation that invokes production actions on selection.

## Donor Preservation

The SHA-256 snapshot manifest is the gate's immutable reference to the current
working tree. The donor remains uncommitted and unchanged because creating its
first commit was prohibited. Any future migration must select a manifest entry,
cite its disposition, implement it in the canonical repository during an
authorized phase, and prove equivalence with canonical contracts.
