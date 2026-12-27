import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncFeedbackVisibility } from '../src/sync/feedbackVisibility';

test('automatic synchronization does not activate page refresh or global progress', () => {
  for (const path of ['/', '/memos']) {
    assert.deepEqual(syncFeedbackVisibility({ running: true, pull: false }, path), { refreshing: false, showProgress: false });
  }
});
test('pull synchronization has exactly one indicator, following page navigation', () => {
  const runtime = { running: true, pull: true, originPath: '/' };
  assert.deepEqual(syncFeedbackVisibility(runtime, '/'), { refreshing: true, showProgress: false });
  assert.deepEqual(syncFeedbackVisibility(runtime, '/memos'), { refreshing: false, showProgress: true });
  assert.deepEqual(syncFeedbackVisibility({ ...runtime, running: false }, '/'), { refreshing: false, showProgress: false });
  assert.deepEqual(syncFeedbackVisibility({ ...runtime, running: false }, '/memos'), { refreshing: false, showProgress: false });
});

test('settings synchronization only shows global progress after leaving its page', () => {
  const runtime = { running: true, pull: false, originPath: '/settings/sync' };
  assert.deepEqual(syncFeedbackVisibility(runtime, runtime.originPath), { refreshing: false, showProgress: false });
  assert.deepEqual(syncFeedbackVisibility(runtime, '/'), { refreshing: false, showProgress: true });
});
