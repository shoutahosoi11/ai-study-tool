import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { createElement } from 'react'
import { Alert, Text } from 'react-native'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'

import type { PostComment, TimelinePost } from '../src/api/posts'
import { styles } from '../src/appStyles'
import { TimelinePostDetailModal } from '../src/components/AppContentComponents'

// Only the network is replaced: the real api functions run on an axios client with this adapter.
const mockNetwork = jest.fn()

jest.mock('../src/api/client', () => ({
  apiClient: require('axios').create({ adapter: (config: unknown) => mockNetwork(config) }),
}))

const post: TimelinePost = {
  id: 'post-1',
  user_id: 'user-other',
  body: '投稿の本文',
  type: 'text',
  question_count: 0,
  repost_count: 0,
  like_count: 0,
  comment_count: 2,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  score: 0,
  username: 'author',
  display_name: '投稿者',
}

function buildComment(id: string, userID: string, content: string): PostComment {
  return {
    id,
    post_id: post.id,
    user_id: userID,
    username: userID,
    display_name: userID,
    content,
    created_at: '2026-12-02T00:00:00Z',
  }
}

const myComment = buildComment('comment-mine', 'user-me', '自分のコメント')
const otherComment = buildComment('comment-other', 'user-other', '他人のコメント')

let renderer: ReactTestRenderer
const onCommentDeleted = jest.fn()

beforeEach(() => {
  jest.clearAllMocks()
  jest.spyOn(Alert, 'alert').mockImplementation(() => {})
  mockNetwork.mockImplementation(async (config) => ({
    config,
    status: 200,
    statusText: 'OK',
    headers: {},
    data: config.method === 'get' ? { comments: [myComment, otherComment] } : { status: 'deleted' },
  }))
})

afterEach(async () => {
  await act(() => renderer.unmount())
})

async function openPostDetail(currentUserID: string) {
  await act(async () => {
    renderer = create(
      createElement(TimelinePostDetailModal, {
        visible: true,
        post,
        currentUserID,
        solving: false,
        questionError: '',
        actionError: '',
        liked: false,
        reposted: false,
        likeBusy: false,
        repostBusy: false,
        onClose: () => {},
        onSolve: () => {},
        onLike: () => {},
        onRepost: () => {},
        onCommentCreated: () => {},
        onCommentDeleted,
      })
    )
  })
}

function textOf(node: ReactTestInstance): string {
  return node.children.map((child) => (typeof child === 'string' ? child : textOf(child))).join('')
}

function findButtons(node: ReactTestInstance, label: string) {
  return node.findAll(
    (child) =>
      child.props.accessibilityRole === 'button' &&
      typeof child.props.onPress === 'function' &&
      textOf(child) === label
  )
}

function findCommentCard(content: string) {
  return renderer.root.findAll(
    (node) =>
      typeof node.type === 'string' &&
      node.props.style === styles.commentCard &&
      node.findAll((child) => child.type === Text && textOf(child) === content).length > 0
  )[0]
}

test('M1: shows the delete button only on my own comment', async () => {
  await openPostDetail('user-me')

  expect(findButtons(findCommentCard('自分のコメント'), '削除')).toHaveLength(1)
  expect(findButtons(findCommentCard('他人のコメント'), '削除')).toHaveLength(0)
})

test('M1: shows no delete button when my id is missing', async () => {
  await openPostDetail('')

  expect(findCommentCard('自分のコメント')).toBeDefined()
  expect(findButtons(renderer.root, '削除')).toHaveLength(0)
})

function deleteRequests() {
  return mockNetwork.mock.calls.map(([config]) => config).filter((config) => config.method === 'delete')
}

function findDeleteButton() {
  return findButtons(findCommentCard('自分のコメント'), '削除')[0]
}

async function press(button: ReactTestInstance) {
  // A user cannot press a disabled button.
  if (button.props.disabled) {
    return
  }
  await act(async () => {
    button.props.onPress()
  })
}

async function pressAlertButton(text: string) {
  const buttons = jest.mocked(Alert.alert).mock.calls[0][2] ?? []
  const button = buttons.find((item) => item.text === text)
  expect(button).toBeDefined()
  await act(async () => {
    button?.onPress?.()
  })
}

test('M2: asks before deleting and sends nothing when canceled', async () => {
  await openPostDetail('user-me')

  await press(findDeleteButton())

  expect(Alert.alert).toHaveBeenCalledTimes(1)
  expect(Alert.alert).toHaveBeenCalledWith('コメントを削除しますか？', 'この操作は取り消せません。', [
    expect.objectContaining({ text: 'キャンセル', style: 'cancel' }),
    expect.objectContaining({ text: '削除', style: 'destructive' }),
  ])
  await pressAlertButton('キャンセル')
  expect(deleteRequests()).toHaveLength(0)
})

test('M3: deletes after confirming, removes only that comment and reports the post once', async () => {
  await openPostDetail('user-me')

  await press(findDeleteButton())
  await pressAlertButton('削除')

  expect(deleteRequests().map((config) => config.url)).toEqual(['/posts/post-1/comments/comment-mine'])
  expect(findCommentCard('自分のコメント')).toBeUndefined()
  expect(findCommentCard('他人のコメント')).toBeDefined()
  expect(onCommentDeleted.mock.calls).toEqual([['post-1']])
})

function failWith(status: number, message: string) {
  return async (config: InternalAxiosRequestConfig) => {
    const response = { config, status, statusText: '', headers: {}, data: { message } }
    throw new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_REQUEST', config, null, response)
  }
}

function failDeleteWith(fail: (config: InternalAxiosRequestConfig) => Promise<never>) {
  const succeed = mockNetwork.getMockImplementation()!
  mockNetwork.mockImplementation((config) => (config.method === 'delete' ? fail(config) : succeed(config)))
}

test('M4: treats a comment that is already gone as deleted, without an error', async () => {
  failDeleteWith(failWith(404, 'comment not found'))
  await openPostDetail('user-me')

  await press(findDeleteButton())
  await pressAlertButton('削除')

  expect(findCommentCard('自分のコメント')).toBeUndefined()
  expect(findCommentCard('他人のコメント')).toBeDefined()
  expect(onCommentDeleted.mock.calls).toEqual([['post-1']])
  expect(Alert.alert).toHaveBeenCalledTimes(1)
})

async function failWithoutResponse(config: InternalAxiosRequestConfig): Promise<never> {
  throw new AxiosError('Network Error', 'ERR_NETWORK', config)
}

test.each([
  ['404 post not found', failWith(404, 'post not found')],
  ['403', failWith(403, 'only your own comment can be deleted')],
  ['500', failWith(500, 'failed to delete comment')],
  ['network error', failWithoutResponse],
])('M5: shows the fixed error and keeps the list on %s', async (_name, fail) => {
  failDeleteWith(fail)
  await openPostDetail('user-me')

  await press(findDeleteButton())
  await pressAlertButton('削除')

  expect(Alert.alert).toHaveBeenCalledTimes(2)
  expect(jest.mocked(Alert.alert).mock.calls[1]).toEqual(['コメントの削除に失敗しました。時間をおいてお試しください'])
  expect(findCommentCard('自分のコメント')).toBeDefined()
  expect(findCommentCard('他人のコメント')).toBeDefined()
  expect(onCommentDeleted).not.toHaveBeenCalled()
})

test('M6: disables the delete button and sends only once while waiting', async () => {
  let answer = () => {}
  const succeed = mockNetwork.getMockImplementation()!
  mockNetwork.mockImplementation(async (config) => {
    if (config.method === 'delete') {
      await new Promise<void>((resolve) => {
        answer = resolve
      })
    }
    return succeed(config)
  })
  await openPostDetail('user-me')

  await press(findDeleteButton())
  await pressAlertButton('削除')

  expect(findDeleteButton().props.disabled).toBe(true)
  await press(findDeleteButton())
  expect(Alert.alert).toHaveBeenCalledTimes(1)
  expect(deleteRequests()).toHaveLength(1)

  await act(async () => answer())
  expect(findCommentCard('自分のコメント')).toBeUndefined()
})
