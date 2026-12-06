import type { SkillId } from './skill.ts';

type Successors = ReadonlyMap<SkillId, readonly SkillId[]>;

// One step of the explicit search stack. The search is iterative so that the depth of a
// graph never limits it. `nextIndex` is local search state, never shared.
interface Frame {
  readonly node: SkillId;
  readonly successors: readonly SkillId[];
  nextIndex: number;
}

// Returns the first cycle found as a closed path that starts at its smallest id (for
// example [1, 2, 3, 1]), or undefined. Starting at the smallest id keeps the message of a
// start-up error the same whichever node the search happens to enter the cycle at.
export function findCycle(successors: Successors): readonly SkillId[] | undefined {
  const finished = new Set<SkillId>();
  for (const start of successors.keys()) {
    const cycle = searchFrom(start, successors, finished);
    if (cycle !== undefined) return cycle;
  }
  return undefined;
}

// `finished` is shared by every start so each node is expanded once, which keeps the whole
// search linear however many paths lead to a node.
function searchFrom(
  start: SkillId,
  successors: Successors,
  finished: Set<SkillId>,
): readonly SkillId[] | undefined {
  if (finished.has(start)) return undefined;

  const stack: Frame[] = [openFrame(start, successors)];
  const onStack = new Set<SkillId>([start]);

  for (let frame = stack.at(-1); frame !== undefined; frame = stack.at(-1)) {
    const next = frame.successors[frame.nextIndex];
    if (next === undefined) {
      stack.pop();
      onStack.delete(frame.node);
      finished.add(frame.node);
      continue;
    }

    frame.nextIndex += 1;
    if (onStack.has(next)) {
      return normalizeCycle(
        stack.map((entry) => entry.node),
        next,
      );
    }
    if (finished.has(next)) continue;

    stack.push(openFrame(next, successors));
    onStack.add(next);
  }
  return undefined;
}

function openFrame(node: SkillId, successors: Successors): Frame {
  return { node, successors: successors.get(node) ?? [], nextIndex: 0 };
}

// `path` runs from the search root to the node that points back at `closingNode`. The tail
// before `closingNode` leads into the cycle and is cut off; the cycle is then rotated to
// start at its smallest id and closed by repeating that id.
function normalizeCycle(path: readonly SkillId[], closingNode: SkillId): readonly SkillId[] {
  const cycle = path.slice(path.indexOf(closingNode));
  const smallest = cycle.reduce((least, id) => Math.min(least, id), closingNode);
  const start = cycle.indexOf(smallest);
  return [...cycle.slice(start), ...cycle.slice(0, start), smallest];
}
