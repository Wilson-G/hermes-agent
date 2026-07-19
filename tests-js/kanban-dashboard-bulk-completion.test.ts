import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'

import { describe, expect, it, vi } from 'vitest'

interface ElementNode {
  type: unknown
  props: Record<string, unknown>
}

interface RenderedBulkBar {
  tree: ElementNode
  rerender: () => ElementNode
}

function loadBulkActionBar() {
  let hookValues: unknown[] = []
  let hookIndex = 0
  const testing: Record<string, (props: Record<string, unknown>) => ElementNode> = {}
  const component = (name: string) => name
  const createElement = (
    type: unknown,
    props: Record<string, unknown> | null,
    ...children: unknown[]
  ): ElementNode => ({ type, props: { ...(props || {}), children } })
  const sdk = {
    React: { createElement, Component: class {} },
    components: {
      Card: component('Card'), CardContent: component('CardContent'),
      Badge: component('Badge'), Button: component('Button'),
      Input: component('Input'), Label: component('Label'),
      Select: component('Select'), SelectOption: component('SelectOption'),
    },
    hooks: {
      useState(initial: unknown) {
        const slot = hookIndex++
        if (!(slot in hookValues)) hookValues[slot] = typeof initial === 'function' ? initial() : initial
        return [hookValues[slot], (value: unknown) => { hookValues[slot] = value }]
      },
      useEffect() {},
      useCallback(fn: unknown) { return fn },
      useMemo(fn: () => unknown) { return fn() },
      useRef(initial: unknown) { return { current: initial } },
    },
    utils: { cn: (...values: unknown[]) => values.filter(Boolean).join(' '), timeAgo: () => '' },
    fetchJSON: vi.fn(),
  }
  const context = {
    window: {
      __HERMES_PLUGIN_SDK__: sdk,
      __HERMES_KANBAN_TESTING__: testing,
      __HERMES_PLUGINS__: { register: vi.fn() },
    },
    console,
    URLSearchParams,
    Set,
  }
  const bundlePath = path.resolve(process.cwd(), '../plugins/kanban/dashboard/dist/index.js')
  vm.runInNewContext(fs.readFileSync(bundlePath, 'utf8'), context, { filename: bundlePath })

  return function render(props: Record<string, unknown>): RenderedBulkBar {
    const rerender = () => {
      hookIndex = 0
      return testing.BulkActionBar(props)
    }
    return { tree: rerender(), rerender }
  }
}

function nodes(root: unknown): ElementNode[] {
  if (!root || typeof root !== 'object' || !('type' in root)) return []
  const node = root as ElementNode
  const children = (node.props.children as unknown[]) || []
  return [node, ...children.flatMap(nodes)]
}

function completeButton(tree: ElementNode): ElementNode {
  const button = nodes(tree).find((node) =>
    node.type === 'Button' && String(node.props.title || '').startsWith('Mark selected tasks as done'))
  expect(button).toBeDefined()
  return button as ElementNode
}

const VERIFY_OUTCOMES = ['goal_complete', 'continue_bounded', 'owner_judgment_required', 'stop']
const OWNER_OUTCOMES = ['goal_complete', 'continue_bounded', 'stop']

describe('Kanban dashboard bulk completion', () => {
  it('keeps the legacy payload for ordinary tasks', () => {
    const onApply = vi.fn()
    const { tree } = loadBulkActionBar()({
      count: 1, selectedTasks: [{ id: 'ordinary', required_completion_outcomes: null }],
      assignees: [], onApply, onDelete: vi.fn(), onClear: vi.fn(), onSelectAllVisible: vi.fn(),
    })

    expect(nodes(tree).find((node) => node.props['aria-label'] === 'Completion outcome')).toBeUndefined()
    ;(completeButton(tree).props.onClick as () => void)()
    expect(onApply).toHaveBeenCalledWith({ status: 'done' }, 'Mark 1 task(s) as done?')
  })

  it.each([
    ['Verify', VERIFY_OUTCOMES, 'owner_judgment_required'],
    ['owner gate', OWNER_OUTCOMES, 'stop'],
  ])('requires and submits an allowed outcome for %s', (_label, allowed, selected) => {
    const onApply = vi.fn()
    const rendered = loadBulkActionBar()({
      count: 1, selectedTasks: [{ id: 'control', required_completion_outcomes: allowed }],
      assignees: [], onApply, onDelete: vi.fn(), onClear: vi.fn(), onSelectAllVisible: vi.fn(),
    })

    expect(completeButton(rendered.tree).props.disabled).toBe(true)
    const select = nodes(rendered.tree).find((node) => node.props['aria-label'] === 'Completion outcome')
    expect(select).toBeDefined()
    ;(select?.props.onValueChange as (value: string) => void)(selected)
    const updated = rendered.rerender()
    expect(completeButton(updated).props.disabled).toBe(false)
    ;(completeButton(updated).props.onClick as () => void)()
    expect(onApply).toHaveBeenCalledWith(
      { status: 'done', outcome: selected },
      'Mark 1 task(s) as done?',
    )
  })

  it('fails closed when selected control cards have no compatible outcome', () => {
    const onApply = vi.fn()
    const { tree } = loadBulkActionBar()({
      count: 3,
      selectedTasks: [
        { id: 'ordinary', required_completion_outcomes: null },
        { id: 'a', required_completion_outcomes: ['owner_judgment_required'] },
        { id: 'b', required_completion_outcomes: OWNER_OUTCOMES },
      ],
      assignees: [], onApply, onDelete: vi.fn(), onClear: vi.fn(), onSelectAllVisible: vi.fn(),
    })

    expect(completeButton(tree).props.disabled).toBe(true)
    expect(nodes(tree).find((node) => node.props.role === 'alert')?.props.children)
      .toContain('Selected control tasks do not share a compatible completion outcome. Complete them separately.')
    ;(completeButton(tree).props.onClick as () => void)()
    expect(onApply).not.toHaveBeenCalled()
  })
})