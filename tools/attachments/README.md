# Attachments

Everything that bolts on is modelled and textured in Blender by `build.py`, headless:

- `gear.glb`: fighters' gear (Forces, Fighters). One mesh for each upgrade.
- `modules.glb`: the modules on capital ships (Forces, Ships). One for each upgrade, and `commander` for any commander.
- `kit.glb`: soldiers' kit (Crew, and ground missions).

Run `tools/attachments/build.sh` (its header says what it needs). The game loads them through `apps/web/src/attachments.ts`, by upgrade id.

To add one: write a function under `@piece("<upgrade id>")`, `@module(...)` or `@kit(...)` from boxes, lathed profiles, slabs, tubes and bolts,
each with a finish from `FINISH`, and build. Anything new that attaches to a ship, a fighter or a person is made here, not from shapes in the game's code.

How the textures are made: each finish is a set of Cycles nodes (paint, chips and bare metal on the edges, grime in the corners, weave, hazard
stripes, grilles, lights). Each file's pieces are unwrapped into one atlas and those nodes are baked into its colour, roughness and metal, normal and light maps.
The pieces are joined, well apart, for the bake: baked one by one, each one's margin paints over the others. `--check` only unwraps, and counts pixels used twice.
