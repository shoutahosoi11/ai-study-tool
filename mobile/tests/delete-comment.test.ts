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

function postDetail(currentUserID: string, shownPost: TimelinePost | null) {
  return createElement(TimelinePostDetailModal, {
        visible: shownPost !== null,
        post: shownPost,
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
}

async function openPostDetail(currentUserID: string) {
  await act(async () => {
    renderer = create(postDetail(currentUserID, post))
  })
}

async function showPost(shownPost: TimelinePost | null) {
  await act(async () => {
    renderer.update(postDetail('user-me', shownPost))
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

async function pressAlertButton(text: string, alertIndex = 0) {
  const buttons = jest.mocked(Alert.alert).mock.calls[alertIndex][2] ?? []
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

// Holds the replies to matching requests until the returned function for each one is called.
function holdReplies(isHeld: (config: InternalAxiosRequestConfig) => boolean) {
  const releases: (() => Promise<void>)[] = []
  const answerNow = mockNetwork.getMockImplementation()!
  mockNetwork.mockImplementation(async (config) => {
    if (isHeld(config)) {
      // The reply is fixed when the request arrives, as on a server.
      const reply = answerNow(config)
      // A failed reply waits too, so it must not count as unhandled until then.
      reply.catch(() => {})
      await new Promise<void>((resolve) => {
        releases.push(() => act(async () => resolve()))
      })
      return reply
    }
    return answerNow(config)
  })
  return releases
}

test('M7: sends once when two confirmations are accepted while the first delete is pending', async () => {
  const releases = holdReplies((config) => config.method === 'delete')
  await openPostDetail('user-me')
  await press(findDeleteButton())
  await press(findDeleteButton())

  await pressAlertButton('削除', 0)
  await pressAlertButton('削除', 1)
  await releases[0]()

  expect(deleteRequests()).toHaveLength(1)
  expect(onCommentDeleted.mock.calls).toEqual([['post-1']])
})

test('M8: sends once when the second confirmation is accepted after the delete finished', async () => {
  await openPostDetail('user-me')
  await press(findDeleteButton())
  await press(findDeleteButton())

  await pressAlertButton('削除', 0)
  await pressAlertButton('削除', 1)

  expect(deleteRequests()).toHaveLength(1)
  expect(onCommentDeleted.mock.calls).toEqual([['post-1']])
})

test('M9: can delete the same comment again after a failure', async () => {
  const succeed = mockNetwork.getMockImplementation()!
  failDeleteWith(failWith(500, 'failed to delete comment'))
  await openPostDetail('user-me')
  await press(findDeleteButton())
  await pressAlertButton('削除', 0)
  mockNetwork.mockImplementation(succeed)

  await press(findDeleteButton())
  await pressAlertButton('削除', 2)

  expect(deleteRequests()).toHaveLength(2)
  expect(findCommentCard('自分のコメント')).toBeUndefined()
  expect(onCommentDeleted.mock.calls).toEqual([['post-1']])
})

const secondPost: TimelinePost = { ...post, id: 'post-2' }
const secondComment: PostComment = { ...buildComment('comment-second', 'user-me', '二つ目の投稿のコメント'), post_id: 'post-2' }

function listCommentsOfBothPosts() {
  mockNetwork.mockImplementation(async (config) => ({
    config,
    status: 200,
    statusText: 'OK',
    headers: {},
    data:
      config.method === 'get'
        ? { comments: config.url === '/posts/post-1/comments' ? [myComment] : [secondComment] }
        : { status: 'deleted' },
  }))
}

test('M10: ignores the comments of a post that was closed before they arrived', async () => {
  listCommentsOfBothPosts()
  const releases = holdReplies((config) => config.method === 'get')
  await openPostDetail('user-me')
  await showPost(null)
  await showPost(secondPost)

  await releases[1]()
  await releases[0]()

  expect(findCommentCard('二つ目の投稿のコメント')).toBeDefined()
  expect(findCommentCard('自分のコメント')).toBeUndefined()
})

test.each([
  ['succeeds', false],
  ['fails', true],
])('M11: an older list request that %s does not touch the newer loading state or error', async (_name, fails) => {
  if (fails) {
    failListOfFirstPost()
  }
  const releases = holdReplies((config) => config.method === 'get')
  await openPostDetail('user-me')
  await showPost(secondPost)

  await releases[0]()

  expect(textOf(renderer.root)).toContain('コメントを読み込み中')
  expect(textOf(renderer.root)).not.toContain('コメントの取得に失敗しました')
})

function failListOfFirstPost() {
  const succeed = mockNetwork.getMockImplementation()!
  mockNetwork.mockImplementation((config) =>
    config.url === '/posts/post-1/comments' ? failWith(500, 'コメントの取得に失敗しました')(config) : succeed(config)
  )
}

test('M12: a list requested before a delete does not bring the comment back', async () => {
  await openPostDetail('user-me')
  // As App.tsx does: it replaces the post with the new count.
  onCommentDeleted.mockImplementation(() => renderer.update(postDetail('user-me', { ...post, comment_count: 1 })))
  const releases = holdReplies((config) => config.method === 'get')
  await press(findDeleteButton())
  // Requested while the comment still exists, for example after a like.
  await showPost({ ...post, like_count: 1 })
  // Lists requested from now on no longer contain it.
  const answerBefore = mockNetwork.getMockImplementation()!
  mockNetwork.mockImplementation(async (config) => {
    const reply = await answerBefore(config)
    return config.method === 'get' && releases.length > 1 ? { ...reply, data: { comments: [otherComment] } } : reply
  })

  await pressAlertButton('削除')
  await releases[1]()
  await releases[0]()

  expect(findCommentCard('自分のコメント')).toBeUndefined()
  expect(findCommentCard('他人のコメント')).toBeDefined()
})

test('M13: deletes on the post the comment belongs to when the next list failed', async () => {
  await openPostDetail('user-me')
  mockNetwork.mockImplementation(async (config) =>
    config.method === 'get'
      ? failWith(500, 'コメントの取得に失敗しました')(config)
      : { config, status: 200, statusText: 'OK', headers: {}, data: { status: 'deleted' } }
  )
  // The comments of the first post stay on the screen.
  await showPost(secondPost)

  await press(findDeleteButton())
  await pressAlertButton('削除')

  expect(deleteRequests().map((config) => config.url)).toEqual(['/posts/post-1/comments/comment-mine'])
  expect(onCommentDeleted.mock.calls).toEqual([['post-1']])
})
