// react-test-renderer ships without types. Only what the tests use is declared here.
declare module 'react-test-renderer' {
  import type { ReactElement } from 'react'

  export type ReactTestInstance = {
    type: unknown
    props: Record<string, any>
    children: (ReactTestInstance | string)[]
    findAll: (predicate: (node: ReactTestInstance) => boolean) => ReactTestInstance[]
  }

  export type ReactTestRenderer = {
    root: ReactTestInstance
    update: (element: ReactElement) => void
    unmount: () => void
  }

  export function create(element: ReactElement): ReactTestRenderer
  export function act(callback: () => void | Promise<void>): Promise<void>
}
