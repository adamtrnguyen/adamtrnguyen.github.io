"""Offline Node ES-module invariant tests for assets/js/m2/ pure simulation logic."""

from __future__ import annotations

import json
import shutil
import subprocess

import pytest

from site_helpers import REPO_ROOT

_M2_INVARIANT_SCRIPT = r"""
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const root = process.argv[1];
const cfg = await import(pathToFileURL(`${root}/assets/js/m2/config.js`).href);
const worldMod = await import(pathToFileURL(`${root}/assets/js/m2/world.js`).href);
const agentsMod = await import(pathToFileURL(`${root}/assets/js/m2/agents.js`).href);

// 1. Seeded 2D Simplex noise determinism and [0, 1] bounds
const n1 = cfg.createSimplex2D(424242);
const n2 = cfg.createSimplex2D(424242);
for (let i = 0; i < 64; i += 1) {
  const x = (i * 0.37) - 5.0;
  const y = (i * 0.53) - 3.0;
  const a = n1(x, y);
  const b = n2(x, y);
  assert.equal(a, b, "Simplex2D must be deterministic for identical seeds");
  assert.ok(a >= 0 && a <= 1, `Simplex2D out of [0,1]: ${a}`);
}

// 2. Continuous muted-center gutterWeight invariant (never cutouts to 0)
const world = worldMod.createWorldState(1337);
world.view.w = 1440;
world.view.h = 900;
worldMod.measureGutter(world);
worldMod.buildField(world, []);

for (let x = 0; x <= 1440; x += 15) {
  const w = worldMod.gutterWeight(world, x);
  assert.ok(w >= cfg.CENTER_WEIGHT - 1e-6 && w <= 1 + 1e-6, `gutterWeight(${x})=${w} out of bounds`);
}
assert.ok(Math.abs(worldMod.gutterWeight(world, 720) - cfg.CENTER_WEIGHT) < 1e-6);
assert.ok(worldMod.gutterWeight(world, 10) > 0.95);
assert.ok(worldMod.gutterWeight(world, 1430) > 0.95);

// 3. L1 flip cap (<= 10) and L2 cultivated ring-buffer cap (<= 25)
for (let k = 0; k < 40; k += 1) {
  const col = world.grid.leftMinCol + (k % Math.max(1, world.grid.leftMaxCol - world.grid.leftMinCol + 1));
  const row = world.grid.topMinRow + (k % Math.max(1, world.grid.bottomMaxRow - world.grid.topMinRow + 1));
  worldMod.triggerL1Flip(world, col, row, 1000 + k * 10);
  worldMod.applyCultivatedTile(world, col, row, (k % 3) + 1);
}
assert.ok(world.l1Flips.length <= cfg.L1_MAX_FLIPS, `L1 cap exceeded: ${world.l1Flips.length}`);
assert.ok(world.cultivated.length <= cfg.L2_MAX_TILES, `L2 cap exceeded: ${world.cultivated.length}`);

// 4. Bounded A* Manhattan pathfinding produces contiguous 4-connected steps to target
const startCol = world.grid.leftMinCol;
const startRow = world.grid.topMinRow;
const goalCol = world.grid.rightMaxCol;
const goalRow = Math.min(world.grid.bottomMaxRow, startRow + 6);
const path = worldMod.planManhattanPath(world, startCol, startRow, goalCol, goalRow, [], null, true, false, 1000);
assert.ok(path.length >= Math.abs(goalCol - startCol) + Math.abs(goalRow - startRow));
let prevC = startCol;
let prevR = startRow;
for (const step of path) {
  const manhattan = Math.abs(step.col - prevC) + Math.abs(step.row - prevR);
  assert.equal(manhattan, 1, `Non-adjacent step (${prevC},${prevR}) -> (${step.col},${step.row})`);
  prevC = step.col;
  prevR = step.row;
}
assert.deepEqual([prevC, prevR], [goalCol, goalRow]);

// 5. Zero mid-step teleport invariant in routeAgentSmoothly()
const agState = agentsMod.createAgentState(null);
const midStepAgent = {
  id: 0,
  inkIdx: 0,
  label: "ag·1",
  side: "left",
  verbs: ["route"],
  verb: "route",
  pendingContextVerb: "",
  briefVerb: "",
  briefVerbUntil: -9999,
  glyphMode: 1,
  col: startCol,
  row: startRow,
  fromCol: startCol,
  fromRow: startRow,
  toCol: startCol + 1,
  toRow: startRow,
  x: worldMod.cellCenterX(world, startCol) + 11.5,
  y: worldMod.cellCenterY(world, startRow),
  state: "move",
  summoned: false,
  crossing: false,
  stepStart: 1000,
  stepDur: 500,
  dwellStart: 0,
  dwellDur: 2000,
  lastEvalPulse: 0,
  arrivalPulseStart: -9999,
  arrivalCheckUntil: -9999,
  path: [{ col: startCol + 2, row: startRow }],
  trace: [],
};
agState.agents.push(midStepAgent);

const snapBefore = {
  fromCol: midStepAgent.fromCol,
  fromRow: midStepAgent.fromRow,
  toCol: midStepAgent.toCol,
  toRow: midStepAgent.toRow,
  x: midStepAgent.x,
  y: midStepAgent.y,
  stepStart: midStepAgent.stepStart,
};
agentsMod.routeAgentSmoothly(world, agState, midStepAgent, goalCol, goalRow, { side: "right", crossing: true }, 1250);
assert.deepEqual(
  {
    fromCol: midStepAgent.fromCol,
    fromRow: midStepAgent.fromRow,
    toCol: midStepAgent.toCol,
    toRow: midStepAgent.toRow,
    x: midStepAgent.x,
    y: midStepAgent.y,
    stepStart: midStepAgent.stepStart,
  },
  snapBefore,
  "routeAgentSmoothly must never snap or overwrite active mid-step interpolation"
);
assert.equal(midStepAgent.path[midStepAgent.path.length - 1].col, goalCol);
assert.equal(midStepAgent.path[midStepAgent.path.length - 1].row, goalRow);

// 6. Persistence JSON budget (< 3 KB)
const payload = agentsMod.buildPersistPayload(world, agState, false, 1500);
const encodedBytes = Buffer.byteLength(JSON.stringify(payload), "utf8");
assert.ok(encodedBytes < 3072, `Persisted M2 payload exceeds 3 KB budget: ${encodedBytes} bytes`);

console.log(JSON.stringify({ ok: true, pathLen: path.length, payloadBytes: encodedBytes }));
"""


def test_m2_blueprint_pure_invariants_via_node() -> None:
    node_bin = shutil.which("node")
    if not node_bin:
        pytest.skip("node not found on PATH")

    proc = subprocess.run(
        [node_bin, "--input-type=module", "-e", _M2_INVARIANT_SCRIPT, str(REPO_ROOT)],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, f"M2 JS invariant check failed:\nSTDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
    summary = json.loads(proc.stdout.strip().splitlines()[-1])
    assert summary["ok"] is True
    assert summary["payloadBytes"] < 3072
