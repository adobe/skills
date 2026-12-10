import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY, HOUR, HUMAN, QUERY, TAKEOVER, closeComment, decide, draftActivity, forkComment, formPlugin, importOfPlugin, importedChange, importedComment,
  importedIssueComment, openFindings, ownersOf, parseCodeowners, staleDraftClosedComment, staleDraftComment, takeoverComment, waitingSince,
} from './pr-policy.mjs';

const CODEOWNERS = `# comment
*                         @trieloff
/.github/                 @trieloff @shsteimer
/plugins/stardust         @paolomoz   # trailing comment
/plugins/aem/forms/eds/   @ravise5
/plugins/commerce/app/    @adobe/commerce-team
docs/*.md                 @writer
`;

test('the last matching CODEOWNERS rule names the owners of a path', () => {
  const rules = parseCodeowners(CODEOWNERS);
  assert.deepEqual(ownersOf(rules, ['README.md']), ['trieloff']);
  assert.deepEqual(ownersOf(rules, ['.github/workflows/x.yml']), ['trieloff', 'shsteimer']);
  assert.deepEqual(ownersOf(rules, ['plugins/stardust/skills/a/SKILL.md']), ['paolomoz']);
  assert.deepEqual(ownersOf(rules, ['plugins/stardust-other/x']), ['trieloff']);
  assert.deepEqual(ownersOf(rules, ['plugins/aem/forms/eds/a.md', 'plugins/commerce/app/b']), ['ravise5', 'adobe/commerce-team']);
  assert.deepEqual(ownersOf(rules, ['docs/a.md', 'docs/sub/b.md']), ['writer', 'trieloff']);
});

const NOW = Date.parse('2026-12-01T12:00:00Z');
const ago = (hours) => new Date(NOW - hours * HOUR).toISOString();
const bot = { __typename: 'Bot', login: 'github-actions' };
const user = (login) => ({ __typename: 'User', login });

function pr({ labels = [], draft = false, author = user('agent-user'), created = ago(2), statuses = [], threads = [], timeline = [], fork = null } = {}) {
  return {
    id: 'PR_1', number: 1, title: 't', url: 'u', isDraft: draft, createdAt: created, headRefOid: 'abcdef1234567',
    isCrossRepository: fork !== null, headRepository: { nameWithOwner: fork ?? 'adobe/skills' },
    author,
    labels: { nodes: labels.map((name) => ({ name })) },
    commits: { nodes: [{ commit: { status: { contexts: statuses } } }] },
    reviewThreads: { nodes: threads },
    timelineItems: { nodes: timeline },
  };
}
const thread = (comments, { resolved = false, outdated = false } = {}) => ({
  isResolved: resolved, isOutdated: outdated,
  comments: { nodes: comments.map(([author, body, hours]) => ({ author, body, path: 'a/SKILL.md', line: 3, createdAt: ago(hours) })) },
});
const opts = { now: NOW, owners: ['owner'], start: 0 };

test('an agent pull request with a denial older than 24 hours is closed', () => {
  const denied = pr({ statuses: [{ context: 'review / claude', state: 'FAILURE', createdAt: ago(25) }, { context: 'review / codex', state: 'SUCCESS', createdAt: ago(25) }] });
  const { actions } = decide(denied, opts);
  assert.equal(actions.length, 1);
  assert.equal(actions[0].type, 'close');
  assert.match(actions[0].findings[0].what, /claude denied abcdef1/);

  const fresh = pr({ statuses: [{ context: 'review / codex', state: 'FAILURE', createdAt: ago(23) }] });
  assert.deepEqual(decide(fresh, opts).actions, []);
  // a person's reply after the denial answers it; one before it, or a bot's, does not
  const denial = [{ context: 'review / codex', state: 'FAILURE', createdAt: ago(30) }];
  const replied = (item) => decide(pr({ statuses: denial, timeline: [item] }), opts).actions;
  assert.deepEqual(replied({ __typename: 'IssueComment', createdAt: ago(5), author: user('agent-user') }), []);
  assert.deepEqual(replied({ __typename: 'PullRequestReview', submittedAt: ago(5), author: user('someone') }), []);
  assert.equal(replied({ __typename: 'IssueComment', createdAt: ago(31), author: user('agent-user') })[0].type, 'close');
  assert.equal(replied({ __typename: 'IssueComment', createdAt: ago(5), author: bot })[0].type, 'close');
  const onLine = pr({ statuses: denial, threads: [thread([[bot, '**codex:** x', 30], [user('agent-user'), 'no, because …', 5]])] });
  assert.deepEqual(decide(onLine, opts).actions, []);

  const errored = pr({ statuses: [{ context: 'review / codex', state: 'ERROR', createdAt: ago(48) }] });
  assert.deepEqual(decide(errored, opts).actions, []);
});

test('a line comment of the AI review counts until it is resolved, outdated or answered by a person', () => {
  const open = thread([[bot, '**codex:** this path does not exist', 30]]);
  assert.equal(openFindings(pr({ threads: [open] }), { start: 0 }).length, 1);
  assert.equal(openFindings(pr({ threads: [thread([[bot, '**codex:** x', 30]], { resolved: true })] }), { start: 0 }).length, 0);
  assert.equal(openFindings(pr({ threads: [thread([[bot, '**codex:** x', 30]], { outdated: true })] }), { start: 0 }).length, 0);
  assert.equal(openFindings(pr({ threads: [thread([[bot, '**codex:** x', 30], [user('agent-user'), 'it does, see …', 2]])] }), { start: 0 }).length, 0);
  assert.equal(openFindings(pr({ threads: [thread([[bot, '**codex:** x', 30], [bot, 'bot reply', 2]])] }), { start: 0 }).length, 1);
  // a person's line comment is not the AI review's
  assert.equal(openFindings(pr({ threads: [thread([[user('someone'), 'nit', 30]])] }), { start: 0 }).length, 0);
  // the same reviewer on the same line is one finding
  assert.equal(openFindings(pr({ threads: [open, thread([[bot, '**codex:** said again', 29]])] }), { start: 0 }).length, 1);
});

test('the 24 hours start again when a pull request is reopened or marked ready, and not before the policy started', () => {
  const statuses = [{ context: 'review / claude', state: 'FAILURE', createdAt: ago(48) }];
  assert.deepEqual(decide(pr({ statuses, timeline: [{ __typename: 'ReadyForReviewEvent', createdAt: ago(2) }] }), opts).actions, []);
  assert.deepEqual(decide(pr({ statuses, timeline: [{ __typename: 'ReopenedEvent', createdAt: ago(2) }] }), opts).actions, []);
  assert.deepEqual(decide(pr({ statuses }), { ...opts, start: NOW - 10 * HOUR }).actions, []);
});

test('a pull request with the human label, a draft and a bot\'s pull request are not closed', () => {
  const statuses = [{ context: 'review / claude', state: 'FAILURE', createdAt: ago(48) }];
  assert.ok(!decide(pr({ statuses, labels: [HUMAN] }), opts).actions.some(({ type }) => type === 'close'));
  assert.ok(!decide(pr({ statuses, draft: true, created: ago(24 * 30) }), opts).actions.some(({ type }) => type === 'close'));
  assert.deepEqual(decide(pr({ statuses, author: { __typename: 'Bot', login: 'renovate' } }), opts).actions, []);
});

test('a week without a code owner gets the takeover label, and an owner acting takes it off', () => {
  const idle = pr({ created: ago(24 * 30), labels: [HUMAN] });
  assert.deepEqual(decide(idle, opts).actions.map(({ type }) => type), ['label']);

  const reviewed = pr({ created: ago(24 * 30), labels: [HUMAN, TAKEOVER], timeline: [{ __typename: 'PullRequestReview', submittedAt: ago(5), author: user('Owner') }] });
  assert.deepEqual(decide(reviewed, opts).actions.map(({ type }) => type), ['unlabel']);

  // others than the owner don't stop the clock, the author's comments don't either
  const chatter = pr({ created: ago(24 * 30), labels: [HUMAN], timeline: [{ __typename: 'IssueComment', createdAt: ago(1), author: user('agent-user') }, { __typename: 'IssueComment', createdAt: ago(1), author: user('bystander') }] });
  assert.deepEqual(decide(chatter, opts).actions.map(({ type }) => type), ['label']);

  // a push by an owner counts
  const pushed = pr({ created: ago(24 * 30), labels: [HUMAN], timeline: [{ __typename: 'PullRequestCommit', commit: { committedDate: ago(3), author: { user: user('owner') } } }] });
  assert.deepEqual(decide(pushed, opts).actions, []);
  // a force push by an owner counts when GitHub saw it, whatever the dates of its commits
  const forced = pr({ created: ago(24 * 30), labels: [HUMAN], timeline: [
    { __typename: 'PullRequestCommit', commit: { committedDate: ago(24 * 20), author: { user: user('owner') } } },
    { __typename: 'HeadRefForcePushedEvent', createdAt: ago(3), actor: user('owner') },
  ] });
  assert.deepEqual(decide(forced, opts).actions, []);
  // a commit dated in the future counts as now, not as then
  const future = pr({ created: ago(24 * 30), labels: [HUMAN], timeline: [{ __typename: 'PullRequestCommit', commit: { committedDate: ago(-24 * 30), author: { user: user('owner') } } }] });
  assert.equal(waitingSince(future, { owners: ['owner'], start: 0, now: NOW }), NOW);

  // the week starts again when the pull request is marked ready
  const ready = pr({ created: ago(24 * 30), labels: [HUMAN], timeline: [{ __typename: 'ReadyForReviewEvent', createdAt: ago(24 * 6) }] });
  assert.deepEqual(decide(ready, opts).actions, []);
});

test('an owner team nobody could resolve lets anyone but the author stop the clock', () => {
  const commented = pr({ created: ago(24 * 30), labels: [HUMAN], timeline: [{ __typename: 'IssueComment', createdAt: ago(1), author: user('bystander') }] });
  assert.equal(waitingSince(commented, { owners: [], anyone: true, start: 0 }), NOW - HOUR);
  assert.deepEqual(decide(commented, { ...opts, owners: [], anyone: true }).actions, []);
});

test('the comments link the policy and mention the owners', () => {
  const text = closeComment([{ what: 'claude denied abcdef1' }], 'adobe/skills');
  assert.match(text, /^<!-- pr-policy:review-overdue -->/);
  assert.match(text, /- claude denied abcdef1/);
  assert.match(text, /\(https:\/\/github\.com\/adobe\/skills\/blob\/main\/CONTRIBUTING\.md#merge-policy\)/);
  assert.match(takeoverComment(['paolomoz', 'adobe/commerce-team'], 'adobe/skills'), /@paolomoz @adobe\/commerce-team: /);
  assert.doesNotMatch(takeoverComment([], 'adobe/skills').replace(/\(https:[^)]*\)/, ''), /@/);
});

test('the query asks GitHub for no more than 100 items of a connection', () => {
  const sizes = [...QUERY.matchAll(/\b(?:first|last):\s*(\d+)/g)].map(([, size]) => Number(size));
  assert.ok(sizes.length > 0);
  for (const size of sizes) assert.ok(size >= 1 && size <= 100, `${size}`);
});

const CREATIVITY = 'plugins/creative-cloud/adobe-for-creativity/skills/configure/SKILL.md';
const denial = [{ context: 'review / claude', state: 'FAILURE', createdAt: ago(30) }];

test('a pull request that changes what is brought in is closed at once, unless its code owners opened it', () => {
  const change = pr({ author: user('someone') });
  const imported = importedChange(change, [CREATIVITY, 'README.md'], { importers: ['solimant'] });
  assert.equal(imported.own, false);
  assert.equal(imported.entries[0].name, 'adobe-for-creativity');
  const { actions } = decide(change, { ...opts, imported });
  assert.deepEqual(actions.map(({ type }) => type), ['close-imported']);

  assert.equal(importedChange(change, ['README.md'], { importers: [] }), null);
  // a team that can't be read: not closed as an import, and still held to the AI review
  const unknown = importedChange(pr({ author: user('someone'), statuses: denial }), [CREATIVITY], { importers: [], anyone: true });
  assert.deepEqual([unknown.own, unknown.unknown], [false, true]);
  assert.deepEqual(decide(pr({ author: user('someone'), statuses: denial }), { ...opts, imported: unknown }).actions.map(({ type }) => type), ['close']);
});

test('an import by its code owners is not closed for the AI review: a maintainer merges it', () => {
  const sync = pr({ author: user('Solimant'), statuses: denial });
  const imported = importedChange(sync, [CREATIVITY], { importers: ['solimant'] });
  const { actions, notes } = decide(sync, { ...opts, imported });
  assert.deepEqual(actions, []);
  assert.match(notes[0], /a maintainer merges it/);
});

test('a change to an import is closed once, and not if it was opened before the policy', () => {
  const reopened = pr({ author: user('someone'), timeline: [{ __typename: 'IssueComment', createdAt: ago(1), author: bot, body: '<!-- pr-policy:imported -->\nClosed' }] });
  const imported = importedChange(reopened, [CREATIVITY], { importers: ['solimant'] });
  assert.deepEqual(decide(reopened, { ...opts, imported }).actions, []);
  const old = pr({ author: user('someone'), created: ago(48) });
  assert.deepEqual(decide(old, { ...opts, imported, start: NOW - HOUR }).actions, []);
  assert.deepEqual(decide(pr({ author: user('someone'), draft: true }), { ...opts, imported }).actions, []);
});

test('an issue form names its plugin, and the comments name the import and its owners', () => {
  const body = '### Plugin\n\ncommerce-app-review\n\n### Skill\n\n_No response_\n';
  assert.equal(formPlugin(body), 'commerce-app-review');
  assert.equal(formPlugin('no form'), null);
  const entry = importOfPlugin('commerce-app-review');
  assert.equal(entry.from, 'adobe/aio-commerce-sdk');
  assert.equal(importOfPlugin('stardust'), null);
  assert.equal(importOfPlugin(null), null);
  const issue = importedIssueComment(entry, 'commerce-app-review', ['adobe/commerce-team'], 'adobe/skills');
  assert.match(issue, /^<!-- pr-policy:imported -->/);
  assert.match(issue, /@adobe\/commerce-team: this issue is about `commerce-app-review`/);
  const close = importedComment([importOfPlugin('adobe-for-creativity')], ['solimant'], 'adobe/skills');
  assert.match(close, /changes adobe-for-creativity, which is brought in from another repository/);
  assert.match(close, /CONTRIBUTING\.md#brought-in-from-another-repository/);
});

const push = { ...opts, canPush: true };

test('a pull request from a fork by someone who can push here is closed, a draft too, and says so in the dry run', () => {
  const fork = decide(pr({ fork: 'someone/skills', author: user('someone') }), push);
  assert.deepEqual(fork.actions.map(({ type }) => type), ['close-fork']);
  assert.match(fork.notes[0], /^from someone\/skills: the AI review can't run on a fork$/);
  const draft = decide(pr({ fork: 'someone/skills', author: user('someone'), draft: true, created: ago(24 * 30) }), push);
  assert.deepEqual(draft.actions.map(({ type }) => type), ['close-fork']);
  assert.match(draft.notes[0], /^draft from someone\/skills/);
  // one comment, also when it changes an import
  const imported = importedChange(pr({ author: user('someone') }), [CREATIVITY], { importers: ['solimant'] });
  assert.deepEqual(decide(pr({ fork: 'someone/skills', author: user('someone') }), { ...push, imported }).actions.map(({ type }) => type), ['close-fork']);
});

test('a pull request from a fork by someone who can\'t push here, or whose access can\'t be read, stays open', () => {
  const outside = decide(pr({ fork: 'someone/skills', author: user('someone') }), opts);
  assert.deepEqual(outside.actions, []);
  assert.match(outside.notes[0], /its author can't push here, so kept/);
  const unknown = decide(pr({ fork: 'someone/skills', author: user('someone') }), { ...opts, canPush: null });
  assert.deepEqual(unknown.actions, []);
  assert.match(unknown.notes[0], /could not be read, so kept/);
  // the rest of the policy still applies to it
  assert.deepEqual(decide(pr({ fork: 'someone/skills', author: user('someone'), created: ago(24 * 30), labels: [HUMAN] }), opts).actions.map(({ type }) => type), ['label']);
});

test('a pull request from a branch here, a bot\'s and a reopened fork are not closed for the fork', () => {
  assert.deepEqual(decide(pr(), opts).actions, []);
  assert.deepEqual(decide(pr({ draft: true }), opts).actions, []);
  assert.deepEqual(decide(pr({ fork: 'renovate/skills', author: { __typename: 'Bot', login: 'renovate' } }), opts), { actions: [], notes: ['opened by a bot'] });
  const closedOnce = { __typename: 'IssueComment', createdAt: ago(1), author: bot, body: '<!-- pr-policy:fork -->\nThank you' };
  const reopened = decide(pr({ fork: 'someone/skills', author: user('someone'), timeline: [closedOnce, { __typename: 'ReopenedEvent', createdAt: ago(0.5) }] }), push);
  assert.deepEqual(reopened.actions, []);
  assert.match(reopened.notes[0], /reopened by a maintainer, so kept/);
  // the marker counts only in a bot's comment: anyone can write it
  const forged = { ...closedOnce, author: user('someone') };
  assert.deepEqual(decide(pr({ fork: 'someone/skills', author: user('someone'), timeline: [forged] }), push).actions.map(({ type }) => type), ['close-fork']);
  const imported = importedChange(pr({ author: user('someone') }), [CREATIVITY], { importers: ['solimant'] });
  const forgedImport = { __typename: 'IssueComment', createdAt: ago(1), author: user('someone'), body: '<!-- pr-policy:imported -->' };
  assert.deepEqual(decide(pr({ author: user('someone'), timeline: [forgedImport] }), { ...opts, imported }).actions.map(({ type }) => type), ['close-imported']);
  // the rest of the policy still applies to it
  assert.deepEqual(decide(pr({ fork: 'someone/skills', created: ago(24 * 30), labels: [HUMAN], timeline: [closedOnce] }), push).actions.map(({ type }) => type), ['label']);
  assert.deepEqual(decide(pr({ fork: 'someone/skills', draft: true, timeline: [closedOnce] }), push).actions, []);
});

test('the comment on a fork says why and how to open it from a branch here', () => {
  const text = forkComment('adobe/skills');
  assert.match(text, /^<!-- pr-policy:fork -->/);
  assert.match(text, /AI review .* can't run on a fork/);
  assert.match(text, /Push your branch to adobe\/skills/);
  assert.match(text, /You can push to adobe\/skills/);
  assert.match(text, /CONTRIBUTING\.md#how-to-contribute/);
});

const days = (n) => ago(24 * n);
const asked = (n) => ({ __typename: 'IssueComment', createdAt: days(n), author: bot, body: '<!-- pr-policy:stale-draft -->\n@agent-user: still planned?' });
const draft = (timeline = [], created = days(40)) => pr({ draft: true, created, timeline });
const draftActions = (p) => decide(p, opts).actions.map(({ type }) => type);

test('a fresh draft is left alone, one idle for two weeks is asked once', () => {
  assert.deepEqual(draftActions(draft([], days(13))), []);
  assert.deepEqual(draftActions(draft([], days(15))), ['ask-draft']);
  assert.match(decide(draft([], days(15)), opts).notes[0], /^draft without activity for 15 day\(s\)$/);
  // asked: not again in the same stretch, and not closed before 30 days
  assert.deepEqual(draftActions(draft([asked(1)], days(15))), []);
  assert.deepEqual(draftActions(draft([asked(10)], days(25))), []);
});

test('activity after the question starts the clock again, and a later stretch is asked again', () => {
  const reply = { __typename: 'IssueComment', createdAt: days(5), author: user('agent-user'), body: 'yes, next week' };
  assert.deepEqual(draftActions(draft([asked(20), reply])), []);
  const pushed = { __typename: 'PullRequestCommit', commit: { committedDate: days(3), author: { user: user('agent-user') } } };
  assert.deepEqual(draftActions(draft([asked(20), pushed])), []);
  const forced = { __typename: 'HeadRefForcePushedEvent', createdAt: days(3), actor: user('agent-user') };
  assert.deepEqual(draftActions(draft([asked(20), forced])), []);
  const review = { __typename: 'PullRequestReview', submittedAt: days(3), author: user('owner') };
  assert.deepEqual(draftActions(draft([asked(20), review])), []);
  // two weeks after that activity, it is asked again
  const oldReply = { ...reply, createdAt: days(15) };
  assert.deepEqual(draftActions(draft([asked(25), oldReply])), ['ask-draft']);
  // opening, reopening, marking ready and converting to a draft count as activity
  for (const __typename of ['ReopenedEvent', 'ReadyForReviewEvent', 'ConvertToDraftEvent']) {
    assert.deepEqual(draftActions(draft([asked(20), { __typename, createdAt: days(2) }])), [], __typename);
  }
});

test('bot comments, bot reviews and bot commits are not activity', () => {
  const botComment = { __typename: 'IssueComment', createdAt: days(1), author: { __typename: 'Bot', login: 'renovate' }, body: 'x' };
  const botReview = { __typename: 'PullRequestReview', submittedAt: days(1), author: bot };
  const botCommit = { __typename: 'PullRequestCommit', commit: { committedDate: days(1), author: { user: { __typename: 'User', login: 'semantic-release-bot[bot]' } } } };
  const botLine = thread([[bot, '**codex:** x', 24]]);
  const idle = pr({ draft: true, created: days(20), timeline: [botComment, botReview, botCommit], threads: [botLine] });
  assert.equal(draftActivity(idle, { now: NOW }), Date.parse(days(20)));
  assert.deepEqual(draftActions(idle), ['ask-draft']);
  // a commit without a GitHub account behind it is a person's; one from the future counts as now
  const unlinked = { __typename: 'PullRequestCommit', commit: { committedDate: days(2), author: { user: null } } };
  assert.equal(draftActivity(draft([unlinked]), { now: NOW }), Date.parse(days(2)));
  const future = { __typename: 'PullRequestCommit', commit: { committedDate: days(-10), author: { user: user('agent-user') } } };
  assert.equal(draftActivity(draft([future]), { now: NOW }), NOW);
  // a person's line comment counts
  assert.deepEqual(draftActions(pr({ draft: true, created: days(40), threads: [thread([[user('owner'), 'nit', 24]])] })), []);
  // a commit made long ago counts when it was pushed: when GitHub first ran checks on it
  const oldCommit = { __typename: 'PullRequestCommit', commit: { committedDate: days(60), author: { user: user('agent-user') } } };
  const pushedLate = draft([asked(20), oldCommit], days(90));
  pushedLate.commits.nodes[0].commit = { author: { user: user('agent-user') }, checkSuites: { nodes: [{ createdAt: days(1) }] }, status: { contexts: [] } };
  assert.equal(draftActivity(pushedLate, { now: NOW }), Date.parse(days(1)));
  assert.deepEqual(draftActions(pushedLate), []);
  // not when a bot made the head commit
  pushedLate.commits.nodes[0].commit.author = { user: { __typename: 'Bot', login: 'renovate' } };
  assert.deepEqual(draftActions(pushedLate), ['close-draft']);
});

test('a draft is closed after 30 days only when it was asked at least 16 days before', () => {
  assert.deepEqual(draftActions(draft([asked(16)], days(31))), ['close-draft']);
  assert.deepEqual(draftActions(draft([asked(17)], days(31))), ['close-draft']);
  // idle long before the rule started: asked first, not closed
  assert.deepEqual(draftActions(draft([], days(90))), ['ask-draft']);
  assert.deepEqual(draftActions(draft([asked(15)], days(90))), []);
  assert.deepEqual(draftActions(draft([asked(16)], days(90))), ['close-draft']);
  // a question anyone could write is not the policy's: it is activity, and the policy asks
  const forged = { ...asked(20), author: user('agent-user') };
  assert.deepEqual(draftActions(draft([forged], days(90))), ['ask-draft']);
  // a question from an earlier stretch doesn't count for this one
  const reply = { __typename: 'IssueComment', createdAt: days(35), author: user('agent-user'), body: 'yes' };
  assert.deepEqual(draftActions(draft([asked(40), reply], days(60))), ['ask-draft']);
});

test('a draft reopened after it was closed for no activity is kept', () => {
  const closed = { __typename: 'IssueComment', createdAt: days(40), author: bot, body: '<!-- pr-policy:stale-draft-closed -->\nclosed' };
  const reopened = decide(draft([asked(56), closed, { __typename: 'ReopenedEvent', createdAt: days(39) }], days(90)), opts);
  assert.deepEqual(reopened.actions, []);
  assert.match(reopened.notes[0], /reopened after it was closed for no activity, so kept/);
});

test('ready pull requests and bots\' drafts are not asked or closed as stale drafts', () => {
  const types = (p) => decide(p, opts).actions.map(({ type }) => type);
  assert.ok(!types(pr({ created: days(90), labels: [HUMAN] })).some((type) => type.endsWith('-draft')));
  assert.deepEqual(types(pr({ created: days(90), labels: [HUMAN, TAKEOVER], timeline: [asked(20)] })), []);
  assert.deepEqual(decide(pr({ draft: true, created: days(90), author: { __typename: 'Bot', login: 'renovate' } }), opts), { actions: [], notes: ['opened by a bot'] });
  // a draft from a fork whose author can't push here is asked like any other
  const fork = decide(pr({ draft: true, created: days(20), fork: 'someone/skills', author: user('someone') }), opts);
  assert.deepEqual(fork.actions.map(({ type }) => type), ['ask-draft']);
  assert.match(fork.notes.join('; '), /can't push here, so kept; draft without activity for 20 day\(s\)/);
});

test('the stale draft comments mention the author, say when and why, and link the policy', () => {
  const question = staleDraftComment('agent-user', NOW - 15 * DAY, NOW, 'adobe/skills');
  assert.match(question, /^<!-- pr-policy:stale-draft -->\n@agent-user: this draft has had no activity for 15 days\. Do you still plan to submit it for review\?/);
  assert.match(question, /mark it ready for review, push to it or reply here\. Otherwise it is closed in 16 days\./);
  assert.match(question, /CONTRIBUTING\.md#merge-policy/);
  const closed = staleDraftClosedComment('agent-user', NOW - 31 * DAY, NOW, 'adobe/skills');
  assert.match(closed, /^<!-- pr-policy:stale-draft-closed -->\n@agent-user: closed, because this draft has had no activity for 31 days/);
  assert.match(closed, /push to its branch and reopen it, or open a new pull request/);
  assert.doesNotMatch(closed, /pr-policy:stale-draft -->/);
});
