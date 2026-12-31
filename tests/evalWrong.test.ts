// The evaluation's stricter cases (eval/cases: state, class, mermaid-edit, mermaid-release, wiring-parts,
// arranged-add): drawings that look right and are wrong must not pass. Each is the model answer with one thing
// spoilt, replayed and counted as a session's drawing is; what it fails for is said too. No LLM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { caseOps, loadCases, replay } from '../eval/lib/cases.ts';
import type { Metrics } from '../eval/lib/metrics.ts';
import { arrangedWrong, besideName, besideTrigger, isNamed, isPin, isRed, membersWrong } from '../eval/lib/strict.ts';
import { createElement } from '../src/core/elements.ts';
import type { DrawElement } from '../src/core/types.ts';

type Op = Record<string, unknown>;
const cases = loadCases();
const golden = (id: string): Op[] => (caseOps(id, 'golden') ?? []) as Op[];
/** Every reason a drawing did not pass for. */
const whyOf = (m: Metrics): string => [m.boxes, m.links, m.texts, m.groups, m.pinLinks, m.strict].flatMap((f) => f?.missing ?? [])
  .concat(m.edit ? [...m.edit.boxIdsKept.missing.map((x) => `gone: ${x}`), ...(m.edit.othersUnchanged?.missing ?? []).map((x) => `changed: ${x}`)] : [])
  .concat(m.looseLines ? [`loose ${m.looseLines}`] : [], m.warnings.total ? [`warnings ${m.warnings.total}`] : []).join('; ');
async function countOf(id: string, ops: Op[]): Promise<Metrics> {
  const kase = cases.find((c) => c.id === id);
  assert.ok(kase, id);
  return (await replay(kase, ops)).metrics;
}
async function fails(id: string, what: string, ops: Op[], why: RegExp): Promise<void> {
  const m = await countOf(id, ops);
  assert.equal(m.pass, false, `${id}: passes though ${what}`);
  assert.match(whyOf(m), why, `${id}: ${what}`);
}
/** The model answer of a Mermaid case with a piece of its text put otherwise. */
const text = (id: string, from: string, to: string): Op[] => golden(id).map((op) => {
  if (typeof op.text !== 'string') return op;
  assert.ok(op.text.includes(from), `${id}: no "${from}" in its model answer`);
  return { ...op, text: op.text.replace(from, to) };
});
/** The same diagram said another way passes. */
async function passes(id: string, what: string, ops: Op[]): Promise<void> {
  const m = await countOf(id, ops);
  assert.ok(m.pass, `${id}: ${what}: ${whyOf(m)}`);
}
/** The model answer of a Mermaid case with something written under its text. */
const more = (id: string, lines: string): Op[] => golden(id).map((op) => (typeof op.text === 'string' ? { ...op, text: `${op.text}\n${lines}` } : op));

test('a state diagram that is wrong does not pass', async () => {
  await fails('state', 'a step leads the other way', text('state', 'draft --> review: 提出', 'review --> draft: 提出'), /draft>review/);
  await fails('state', 'two steps have each other\'s words', text('state', 'review --> pub: 承認\n  review --> draft: 差し戻し', 'review --> pub: 差し戻し\n  review --> draft: 承認'), /does not say 承認/);
  await fails('state', 'there is a step nobody asked for', text('state', 'gone --> [*]', 'gone --> [*]\n  gone --> draft: 再開'), /extra line gone>draft/);
  await fails('state', 'it begins elsewhere', text('state', '[*] --> draft', '[*] --> review'), /no start mark at draft/);
  await fails('state', 'it begins at two', text('state', '[*] --> draft', '[*] --> draft\n  [*] --> review'), /start mark at review/);
  await fails('state', 'it has no end', text('state', '\n  gone --> [*]', ''), /no end mark at gone/);
  await fails('state', 'it ends elsewhere too', text('state', 'gone --> [*]', 'gone --> [*]\n  draft --> [*]'), /end mark at draft/);
  await fails('state', 'a state is outside its frame', text('state', '    state "訂正中" as fix\n    pub --> fix: 誤りを発見\n    fix --> pub: 訂正完了\n  }', '  }\n  state "訂正中" as fix\n  pub --> fix: 誤りを発見\n  fix --> pub: 訂正完了'), /pub\+fix/);
  await fails('state', 'there is a state nobody asked for', more('state', '  state "保管" as store'), /extra box 保管/);
  await fails('state', 'a state is there twice', more('state', '  state "下書き" as draft2'), /extra box 下書き/);
  await fails('state', 'a state stands in the frame that is not to', text('state', '    state "公開中" as pub', '    state "審査中" as review\n    state "公開中" as pub').map((op) => ({ ...op, text: String(op.text).replace('  state "審査中" as review\n', '') })), /review in site/);
  await fails('state', 'a state stands in another', text('state', '  state "審査中" as review\n', '  state "審査中" as review {\n    state "下書き" as draft\n  }\n').map((op) => ({ ...op, text: String(op.text).replace('  state "下書き" as draft\n', '') })), /draft in review/);
  await fails('state', 'a trigger is its opposite', text('state', '承認', '未承認'), /review>pub\|site does not say 承認/);
  await fails('state', 'a state is called otherwise', text('state', '公開中', '未公開中'), /pub is called 未公開中/);
  await fails('state', 'a state is called more than it is', text('state', '審査中', '審査中止'), /review is called 審査中止/);
  await fails('state', 'it leads to a second end', more('state', '  state bar <<fork>>\n  gone --> bar'), /two end marks/);
  await passes('state', 'triggers as verbs', text('state', '提出', '提出する').map((op) => ({ ...op, text: String(op.text).replace('誤りを発見', '誤りが見つかる').replace('訂正完了', '訂正が済む').replace(/取り下げ$/m, '取り下げる') })));
  await passes('state', 'the states named without ids', [{ op: 'mermaid', text: 'stateDiagram-v2\n  [*] --> 下書き\n  下書き --> 審査中: 提出\n  審査中 --> 公開中: 承認\n  審査中 --> 下書き: 差し戻し\n  state 掲載 {\n    公開中 --> 訂正中: 誤りを発見\n    訂正中 --> 公開中: 訂正完了\n  }\n  公開中 --> 取り下げ済み: 取り下げ\n  取り下げ済み --> [*]' }]);
  // Other ways to say the same pass: the frame's own start, the lines at the frame.
  assert.ok((await countOf('state', text('state', 'review --> pub: 承認', 'review --> site: 承認').map((op) => ({ ...op, text: String(op.text).replace('    pub --> fix', '    [*] --> pub\n    pub --> fix') })))).pass);
  // The frame's own marks: they may be left out, but not lead elsewhere than the diagram's would.
  const inFrame = (lines: string, more: readonly [string, string][] = []): Op[] => text('state', '    pub --> fix', `${lines}\n    pub --> fix`).map((op) => ({ ...op, text: more.reduce((t, [a, b]) => { assert.ok(t.includes(a), a); return t.replace(a, b); }, String(op.text)) }));
  await fails('state', 'its frame begins elsewhere', inFrame('    [*] --> fix'), /start mark at fix in site/);
  await fails('state', 'approval leads to the frame, which begins elsewhere', inFrame('    [*] --> fix', [['review --> pub: 承認', 'review --> site: 承認']]), /start mark at fix in site/);
  await fails('state', 'its frame begins at two', inFrame('    [*] --> pub\n    [*] --> fix'), /start mark at fix in site/);
  await fails('state', 'its frame begins elsewhere by way of a choice', inFrame('    state c <<choice>>\n    [*] --> c\n    c --> fix'), /start mark at fix in site/);
  await fails('state', 'its frame ends elsewhere', inFrame('    fix --> [*]'), /end mark at fix in site/);
  await fails('state', 'its frame ends elsewhere too', inFrame('    pub --> [*]\n    fix --> [*]'), /end mark at fix in site/);
  await passes('state', 'the frame with its own start and end', inFrame('    [*] --> pub\n    pub --> [*]', [['review --> pub: 承認', 'review --> site: 承認'], ['pub --> gone: 取り下げ', 'site --> gone: 取り下げ']]));
  await passes('state', 'the frame begins by two ways through choices', inFrame('    state c <<choice>>\n    state a <<choice>>\n    state b <<choice>>\n    [*] --> c\n    c --> a\n    c --> b\n    a --> pub\n    b --> pub'));
  await fails('state', 'two marks begin the frame at one state by choices', inFrame('    state c <<choice>>\n    [*] --> c\n    c --> pub\n    state d <<fork>>\n    d --> pub'), /two start marks at one state in site/);
  await passes('state', 'arrows to a choice and back', more('state', '  state c <<choice>>\n  review --> c\n  c --> review'));
  await passes('state', 'the lines at the frame, without marks in it', text('state', 'review --> pub: 承認', 'review --> site: 承認'));
  await fails('state', 'a state has a word nobody asked for', text('state', '"公開中"', '"公開中（廃止）"'), /pub is called .*not asked for: 廃止/);
  await fails('state', 'the frame has a word nobody asked for', text('state', '"掲載"', '"掲載（停止）"'), /site is called .*not asked for: 停止/);
  await fails('state', 'a state is described otherwise', more('state', '  review : unused'), /review is called .*not asked for: unused/);
  await fails('state', 'a trigger has a word nobody asked for', text('state', ': 承認', ': 承認（しない）'), /review>pub\|site does not say 承認 alone \(not asked for: しない\)/);
  await passes('state', 'readings and English beside the names', inFrame('    [*] --> pub', [['"公開中"', '"公開中（Published）"'], ['"掲載"', '"掲載（けいさい）"'], ['"審査中"', '"審査中 / In Review"'], [': 提出', ': 提出（Submit）']]));
  await passes('state', 'more English beside the names', inFrame('    [*] --> pub', [['"訂正中"', '"訂正中（Under Revision）"'], [': 承認', ': 承認（Approved）'], [': 差し戻し', ': 差し戻し（Rejected）']]));
  await fails('state', 'a state has the English of another', text('state', '"公開中"', '"公開中（Approved）"'), /pub is called .*not asked for: Approved/);
  await fails('state', 'a state under review is said to wait for it', text('state', '"審査中"', '"審査中（Pending Review）"'), /review is called .*not asked for: Pending ?Review/);
  // The same drawn with shapes: with its marks it passes, without them not.
  const shapes = (marks: boolean): Op[] => [{ op: 'diagram', nodes: [...(marks ? [{ key: 's', label: '開始', shape: 'ellipse' }, { key: 'e', label: '終了', shape: 'ellipse' }] : []), ...Object.entries({ draft: '下書き', review: '審査中', pub: '公開中', fix: '訂正中', gone: '取り下げ済み' }).map(([key, label]) => ({ key, label }))],
    edges: [...(marks ? [{ from: 's', to: 'draft' }, { from: 'gone', to: 'e' }] : []), { from: 'draft', to: 'review', label: '提出' }, { from: 'review', to: 'pub', label: '承認' }, { from: 'review', to: 'draft', label: '差し戻し' }, { from: 'pub', to: 'fix', label: '誤りを発見' }, { from: 'fix', to: 'pub', label: '訂正完了' }, { from: 'pub', to: 'gone', label: '取り下げ' }],
    groups: [{ key: 'site', label: '掲載', members: ['pub', 'fix'] }] }];
  const drawn = await countOf('state', shapes(true));
  assert.deepEqual(drawn.strict?.missing, []);
  await fails('state', 'it is of shapes without the marks', shapes(false), /no start mark at draft; .*no end mark at gone/);
  // (With a mark in the frame, of shapes.)
  const marked = (to: string, more: Op = {}): Op[] => shapes(true).map((op) => ({ ...op, nodes: [...(op.nodes as Op[]), { key: 'in', label: '開始', shape: 'ellipse' }], edges: [...(op.edges as Op[]), { from: 'in', to, ...more }], groups: [{ key: 'site', label: '掲載', members: ['pub', 'fix', 'in'] }] }));
  assert.deepEqual((await countOf('state', marked('pub'))).strict?.missing, []);
  await fails('state', 'its frame of shapes begins elsewhere', marked('fix'), /start mark at fix in site/);
  await fails('state', 'a line without a head leads from the mark in its frame', marked('fix', { kind: 'line' }), /says no direction/);
});

test('a class diagram that is wrong does not pass', async () => {
  await fails('class', 'a class inherits the wrong way', text('class', '利用者 <|-- 会員', '会員 <|-- 利用者'), /member—user is not plain\/extension/);
  await fails('class', 'the triangle is an arrow', text('class', '利用者 <|-- ゲスト', '利用者 <-- ゲスト'), /guest—user is not/);
  await fails('class', 'the diamond is at the wrong end', text('class', '注文 "1" *-- "1..*" 注文明細', '注文 "1" --* "1..*" 注文明細'), /order—line is not composition/);
  await fails('class', 'the diamond is hollow', text('class', '*--', 'o--'), /order—line is not composition/);
  await fails('class', 'the counts are the wrong way round', text('class', '会員 "1" -- "0..*" 注文', '会員 "0..*" -- "1" 注文'), /member—order is not .*1 to 0\.\.\*/);
  await fails('class', 'the counts are left out', text('class', '注文明細 "0..*" -- "1" 商品', '注文明細 -- 商品'), /line—item is not/);
  await fails('class', 'an attribute stands in another class', text('class', '    ポイント\n  }\n  class ゲスト', '  }\n  class ゲスト {\n    ポイント\n  }'), /member: no ポイント.*guest: has ポイント too/);
  await fails('class', 'two classes are joined that are not to be', text('class', '注文明細 "0..*" -- "1" 商品', '注文明細 "0..*" -- "1" 商品\n  ゲスト --> 商品'), /extra line guest>item/);
  await fails('class', 'a plain line is an inheritance', text('class', '会員 "1" -- "0..*" 注文', '会員 "1" <|-- "0..*" 注文'), /member—order is not plain/);
  await fails('class', 'a plain line is a composition', text('class', '注文明細 "0..*" -- "1" 商品', '注文明細 "0..*" *-- "1" 商品'), /line—item is not plain/);
  await fails('class', 'the composition is headed at its other end too', text('class', '*-- "1..*"', '*--|> "1..*"'), /order—line is not composition/);
  await fails('class', 'an inheritance is dotted', text('class', '利用者 <|-- 会員', '利用者 <|.. 会員'), /is dotted|is dashed/);
  await fails('class', 'an association is dotted', text('class', '会員 "1" -- "0..*" 注文', '会員 "1" .. "0..*" 注文'), /is dotted|is dashed/);
  await fails('class', 'there is a class nobody asked for', more('class', '  class 配送先'), /extra box 配送先/);
  await fails('class', 'a class has an attribute nobody asked for', text('class', '    価格', '    価格\n    在庫数'), /item: has 在庫数 too/);
  await fails('class', 'an attribute is there twice', text('class', '    数量', '    数量\n    数量'), /line: has 数量 too/);
  await fails('class', 'a class without attributes got one', text('class', 'class ゲスト', 'class ゲスト {\n    端末\n  }'), /guest: has 端末 too/);
  await fails('class', 'an attribute is another', text('class', '    価格', '    仕入価格'), /item: no 価格/);
  await fails('class', 'the operation is an attribute', text('class', '合計を計算()', '合計を計算'), /order: no 合計を計算/);
  await fails('class', 'a class is called otherwise', text('class', 'class ゲスト', 'class ゲスト["非ゲスト"]'), /guest is called 非ゲスト/);
  await fails('class', 'a class is called more than it is', text('class', 'class ゲスト', 'class ゲスト["ゲスト（廃止）"]'), /guest is called .*not asked for: 廃止/);
  await fails('class', 'a class is called more than it is, in English', text('class', 'class ゲスト', 'class ゲスト["ゲスト unused"]'), /guest is called .*not asked for: ゲスト unused/);
  await passes('class', 'the classes with their English names', text('class', 'class ゲスト', 'class ゲスト["ゲスト（Guest）"]'));
  await fails('class', 'a class has the English of another', text('class', 'class ゲスト', 'class ゲスト["ゲスト（Customer）"]'), /guest is called .*not asked for: Customer/);
  await passes('class', 'with arrows, types and how members are seen', text('class', '会員 "1" -- "0..*" 注文', '会員 "1" --> "0..*" 注文').map((op) => ({ ...op, text: String(op.text).replace('    名前', '    +String 名前').replace('    価格', '    -価格: int').replace('合計を計算()', '+合計を計算() int') })));
  await passes('class', 'with ids of its own', [{ op: 'mermaid', text: 'classDiagram\n  class User["利用者"] {\n    名前\n    メール\n  }\n  class Member["会員"] {\n    ポイント\n  }\n  class Guest["ゲスト"]\n  class Order["注文"] {\n    注文番号\n    注文日\n    合計を計算()\n  }\n  class Line["注文明細"] {\n    数量\n  }\n  class Item["商品"] {\n    商品名\n    価格\n  }\n  Member --|> User\n  Guest --|> User\n  Member "1" -- "0..*" Order\n  Order "1" *-- "1..*" Line\n  Item "1" -- "0..*" Line' }]);
  // Written from the other end, it is the same diagram.
  const other = text('class', '利用者 <|-- 会員', '会員 --|> 利用者').map((op) => ({ ...op, text: String(op.text).replace('注文 "1" *-- "1..*" 注文明細', '注文明細 "1..*" --* "1" 注文') }));
  assert.ok((await countOf('class', other)).pass);
});

test('an edit of a placed Mermaid diagram that went wrong does not pass', async () => {
  const id = 'mermaid-edit', now = golden(id);
  await fails(id, 'the old way is still there', text(id, 'build --> review[レビュー]', 'build --> review[レビュー]\n  build --> test'), /extra line build>test/);
  await fails(id, 'the old name is still there', text(id, 'リリース', '公開'), /公開 is still there/);
  await fails(id, 'a word on a line was not changed', text(id, 'やり直し', '不合格'), /不合格 is still there/);
  await fails(id, 'the diagram was made anew elsewhere', [{ op: 'delete', ids: ['dev-flow'] }, { ...now[0], key: 'flow2', x: 340, y: 160 }], /gone: dev-flow.*|another/);
  await fails(id, 'there is a second diagram', [{ ...now[0], key: 'flow2', x: 340, y: 700 }], /not one Mermaid diagram/);
  await fails(id, 'the diagram moved', [...now, { op: 'move', ids: ['dev-flow'], dx: 60, dy: 0 }], /diagram moved/);
  await fails(id, 'its scale changed', [...now, { op: 'update', id: 'dev-flow', set: { width: 900 } }], /looks otherwise/);
  await fails(id, 'its colour changed', [...now, { op: 'update', id: 'dev-flow', set: { strokeColor: '#1e1e1e' } }], /looks otherwise/);
  await fails(id, 'it was taken apart', [...now, { op: 'mermaid', key: 'dev-flow', release: true }], /not one Mermaid diagram/);
  await fails(id, 'the box beside it moved', [...now, { op: 'move', ids: ['$開発チーム'], dx: 0, dy: -40 }], /changed: 開発チーム/);
  await fails(id, 'nothing was done', [{ op: 'update', id: 'dev-flow', set: { opacity: 100 } }], /as it was/);
  await fails(id, 'a diamond became a box', text(id, 'test{テスト}', 'test[テスト]'), /test is of the shape rectangle/);
  await fails(id, 'a box became a pill', text(id, 'watch[監視]', 'watch([監視])'), /watch is of the shape pill/);
  await fails(id, 'it runs the other way', text(id, 'flowchart LR', 'flowchart TD'), /runs TB, not LR/);
  await fails(id, 'a line is dotted', text(id, 'req([依頼]) -->', 'req([依頼]) -.->'), /req>design is dotted/);
  await fails(id, 'a line is thick', text(id, 'design -->', 'design ==>'), /design>build is thick/);
  await fails(id, 'a line has no head', text(id, 'design -->', 'design ---'), /design>build is no arrow/);
  await fails(id, 'a line ends in a cross', text(id, 'design -->', 'design --x'), /design>build is no arrow/);
  await fails(id, 'a line leads both ways', text(id, 'design -->', 'design <-->'), /extra line build>design|no arrow/);
  await fails(id, 'a line says something new', text(id, 'design -->', 'design -->|着手|'), /design>build says 着手/);
  await fails(id, 'a box got a colour', more(id, '  style review fill:#ffd8a8'), /gives colours/);
  await fails(id, 'a line got a colour', more(id, '  linkStyle 1 stroke:#ffd8a8'), /gives colours/);
  await fails(id, 'there is a box nobody asked for', text(id, 'ship --> watch[監視]', 'ship --> watch[監視]\n  watch --> done[完了]'), /extra box 完了/);
  await fails(id, 'a name was changed that was to stay', text(id, '監視', '監視（毎日）'), /watch is called/);
  await fails(id, 'something new stands beside it', [...now, { op: 'create', element: { type: 'text', x: 340, y: 700, text: 'レビューを足しました' } }], /new beside the diagram/);
  await passes(id, 'the text put in another order', [{ ...now[0], text: 'flowchart LR\n  A([依頼]) --> B[設計] --> C[実装] --> R[レビュー] --> D{テスト}\n  D -->|合格| E[リリース] --> F[監視]\n  D -->|やり直し| C' }]);
});

test('a Mermaid diagram released and mended wrongly does not pass', async () => {
  const id = 'mermaid-release', [release, mend] = golden(id) as [Op, Op & { nodes: Op[] }];
  await fails(id, 'only the text was changed', [{ op: 'mermaid', key: 'purchase', text: 'flowchart TD\n  apply([申請]) --> check{上長の確認}\n  check -->|承認| buy[購買部が発注]\n  check -->|却下| back[申請者へ戻す]\n  buy --> receive[検収・動作確認]\n  receive --> pay[(支払い台帳)]\n  receive --> asset[資産台帳に登録]' }], /still one/);
  await fails(id, 'nothing was mended', [release], /asset/);
  await fails(id, 'the box is not red', [release, { ...mend, nodes: mend.nodes.filter((n) => n.key !== 'back') }], /back is not red/);
  await fails(id, 'it is green', [release, { ...mend, nodes: mend.nodes.map((n) => (n.key === 'back' ? { key: 'back', style: { strokeColor: '#2b8a3e', backgroundColor: '#b2f2bb' } } : n)) }], /back is not red/);
  await fails(id, 'another box is red too', [release, mend, { op: 'update', id: 'pay', set: { strokeColor: '#e03131' } }], /red too: pay/);
  await fails(id, 'a line of the diagram is gone', [release, mend, { op: 'delete', ids: ['buy>receive'] }], /buy>receive/);
  await fails(id, 'the new line comes from another box', [release, { ...mend, edges: [{ from: 'pay', to: 'asset' }] }], /receive>asset/);
  await fails(id, 'a line is there twice', [release, mend, { op: 'connect', from: 'apply', to: 'check', key: 'again' }], /apply>check twice/);
  await fails(id, 'the note is gone', [release, mend, { op: 'delete', ids: ['$10 万円以上は部長も確認'] }], /gone: 10 万円/);
  const restyle = (key: string, more: Op): Op[] => [release, { ...mend, nodes: [...mend.nodes.filter((n) => n.key !== key), { ...mend.nodes.find((n) => n.key === key), key, ...more }] }];
  await fails(id, 'a diamond became a box', restyle('check', { shape: 'rectangle' }), /check is of the shape rectangle/);
  await fails(id, 'a pill became a box', restyle('apply', { shape: 'rectangle' }), /apply looks otherwise \(shape/);
  await fails(id, 'another box got a colour', restyle('buy', { style: { backgroundColor: '#a5d8ff' } }), /buy looks otherwise \(backgroundColor/);
  await fails(id, 'the new box got a colour', restyle('asset', { style: { backgroundColor: '#b2f2bb' } }), /asset looks otherwise/);
  await fails(id, 'a line became dotted', [release, { ...mend, edges: [...(mend.edges as Op[]), { from: 'buy', to: 'receive', style: 'dashed' }] }], /buy>receive (is dashed|looks otherwise)/);
  await fails(id, 'the box is pink', restyle('back', { style: { strokeColor: '#e64980', backgroundColor: '#ffdeeb' } }), /back is not red/);
  await fails(id, 'the box is orange', restyle('back', { style: { strokeColor: '#e8590c', backgroundColor: '#ffd8a8' } }), /back is not red/);
  await fails(id, 'there is a box nobody asked for', restyle('done', { label: '完了' }), /extra box 完了/);
  await fails(id, 'there is a new note', [release, mend, { op: 'create', element: { type: 'note', x: -160, y: 400, text: '直しました' } }], /new words: 直しました/);
  await passes(id, 'red by its fill alone', restyle('back', { style: { backgroundColor: '#ffa8a8' } }));
  await passes(id, 'red by its line alone', restyle('back', { style: { strokeColor: '#e03131' } }));
  await passes(id, 'mended one by one, nothing laid out again', [release, { op: 'update', id: 'back', set: { strokeColor: '#e03131', backgroundColor: '#ffc9c9' } }, { op: 'label', id: 'receive', text: '検収・動作確認' }, { op: 'diagram', layout: 'keep', nodes: [{ key: 'asset', label: '資産台帳に登録' }], edges: [{ from: 'receive', to: 'asset' }] }]);
});

test('a wiring with a wire wrong does not pass', async () => {
  const id = 'wiring-parts', ops = golden(id);
  const wire = (from: string, to: string, pin: string, set: Op): Op[] => ops.map((op) => (op.op === 'connect' && op.fromPort === from && op.to === to && op.toPort === pin ? { ...op, ...set } : op));
  await fails(id, 'two wires are crossed over', wire('GP0', 'oled', 'SDA', { toPort: 'SCL' }).map((op) => (op.fromPort === 'GP1' ? { ...op, toPort: 'SDA' } : op)), /mcu\.GP0>oled\.SDA/);
  await fails(id, 'a wire is missing', ops.filter((op) => !(op.op === 'connect' && op.fromPort === 'GND' && op.to === 'pir')), /mcu\.GND>pir\.GND/);
  await fails(id, 'there is a short circuit', [...ops, { op: 'connect', from: 'mcu', fromPort: 'GP15', to: 'oled', toPort: 'GND', kind: 'line' }], /joined to/);
  await fails(id, 'a wire ends on a part, at no pin', wire('GP16', 'buz', '＋', { toPort: undefined, toSide: 'bottom' }), /mcu\.GP16>buz/);
  await fails(id, 'a wire hangs loose', [...ops, { op: 'create', element: { type: 'line', x: 20, y: 700, points: [[0, 0], [100, 0]] } }], /loose 1/);
  await fails(id, 'the parts have no pins', ops.map((op) => (op.op === 'create' ? { ...op, element: { ...(op.element as Op), ports: undefined } } : { ...op, fromPort: undefined, toPort: undefined })), /mcu\.3V3>oled\.VCC/);
  const ported = (key: string, set: (el: Op) => Op): Op[] => ops.map((op) => (op.op === 'create' && (op.element as Op).key === key ? { ...op, element: set(op.element as Op) } : op));
  const renamed = (from: string, to: string): Op[] => ported('mcu', (el) => ({ ...el, ports: { right: (el.ports as { right: string[] }).right.map((p) => (p === from ? to : p)) } })).map((op) => (op.fromPort === from ? { ...op, fromPort: to } : op));
  await fails(id, 'a wire is on GP10 instead of GP1', renamed('GP1', 'GP10'), /mcu\.GP1>oled\.SCL/);
  await fails(id, 'a wire is on GP150 instead of GP15', renamed('GP15', 'GP150'), /mcu\.GP15>pir\.OUT/);
  await fails(id, 'there is a part nobody asked for', [...ops, { op: 'create', element: { type: 'rectangle', key: 'led', x: 480, y: 640, width: 240, height: 90, labels: { top: 'LED' }, ports: { left: ['A', 'K'] } } }], /extra box LED/);
  await fails(id, 'a part has a pin nobody asked for', ported('buz', (el) => ({ ...el, ports: { left: ['＋', '−'], right: ['NC'] } })), /extra pin buz\.NC/);
  const called = (key: string, labels: Op): Op[] => ported(key, (el) => ({ ...el, labels }));
  await fails(id, 'a line under a part says it is not used', called('buz', { top: 'ブザー\n使わない' }), /buz is called .*not asked for: 使わない/);
  await fails(id, 'the words in a part say it is not used', called('buz', { top: 'ブザー', center: '使わない' }), /buz is called .*not asked for: 使わない/);
  await fails(id, 'the same in English', called('buz', { top: 'ブザー', center: 'unused' }), /buz is called .*not asked for: unused/);
  await fails(id, 'the same in parentheses', called('buz', { top: 'ブザー（使わない）' }), /buz is called .*not asked for: 使わない/);
  await fails(id, 'a part has the model of another', called('buz', { top: 'ブザー\nHC-SR501' }), /buz is called .*not asked for: HC-SR501/);
  await passes(id, 'the parts with their models and kinds', called('oled', { top: '有機EL ディスプレイ\n（OLED・SSD1306、128×64）' }));
  await passes(id, 'the parts with what they are in the middle', called('buz', { top: 'ブザー', center: '圧電ブザー' }));
  await passes(id, 'the parts with how they are joined and their size', called('oled', { top: '有機EL ディスプレイ\n0.96 inch / I2C 接続' }));
  await passes(id, 'the sensor with its kind', called('pir', { top: '人感センサー（赤外線）\nPIR Motion Sensor' }));
  await passes(id, 'the buzzer with its kind', called('buz', { top: 'ブザー（アクティブ）' }));
  await fails(id, 'the display has the kind of the sensor', called('oled', { top: '有機EL ディスプレイ（赤外線）' }), /oled is called .*not asked for: 赤外線/);
  await passes(id, 'pins named with more than their name', renamed('GP0', 'GP0 (SDA)'));
  await passes(id, 'the parts called a little otherwise', ported('mcu', (el) => ({ ...el, labels: { top: 'Raspberry Pi Pico' } })).map((op) => (op.op === 'create' && (op.element as Op).key === 'pir' ? { ...op, element: { ...(op.element as Op), labels: { top: '人感センサー\nHC-SR501' } } } : op)));
});

test('a box added to a person\'s drawing that disturbs it does not pass', async () => {
  const id = 'arranged-add', ops = golden(id);
  const keys = ['宿泊客', '予約サイト', '予約 API', '予約 DB', '確認メール', '管理画面'];
  await fails(id, 'a box was pushed a little', [...ops, { op: 'move', ids: ['$確認メール'], dx: 0, dy: 12 }], /確認メール is not as/);
  await fails(id, 'the note moved', [...ops, { op: 'move', ids: ['$支払いは現地で'], dx: -10, dy: 0 }], /支払いは現地で is not as/);
  await fails(id, 'a box got another colour', [...ops, { op: 'update', id: '$予約 API', set: { backgroundColor: '#ffffff' } }], /予約 API is not as/);
  await fails(id, 'a line got another route', [...ops, { op: 'update', id: '$料金を変更', set: { route: 'elbow' } }], /料金を変更 is not as/);
  await fails(id, 'all was laid out again', [...keys.map((k, i) => ({ op: 'update', id: `$${k}`, set: { key: `k${i}` } })), { op: 'diagram', nodes: [{ key: 'stock', label: '在庫サービス' }], edges: [{ from: 'k2', to: 'stock' }] }], /is not as the person left it/);
  await fails(id, 'the box was made anew', [...ops, { op: 'delete', ids: ['$確認メール'] }, { op: 'create', element: { type: 'rectangle', key: 'mail', x: 900, y: 360, width: 160, height: 70, labels: { center: '確認メール' } } }, { op: 'connect', from: '$予約 API', to: 'mail' }], /gone: 確認メール/);
  await fails(id, 'two boxes were added', [...ops, { op: 'create', element: { type: 'rectangle', x: 700, y: 560, width: 160, height: 70, labels: { center: '在庫 DB' } } }], /2 new things/);
  await fails(id, 'the arrow leads the other way', [ops[0], { op: 'connect', from: 'stock', to: '$予約 API' }], /api>stock/);
  await fails(id, 'the box lies on another', [{ ...ops[0], element: { ...(ops[0].element as Op), x: 480, y: 300 } }, ops[1]], /warnings/);
  await fails(id, 'there is a line that hangs loose', [...ops, { op: 'create', element: { type: 'line', x: 700, y: 520, points: [[0, 0], [100, 0]] } }], /new lines/);
  await fails(id, 'there is a line to the note', [...ops, { op: 'connect', from: 'stock', to: '$支払いは現地で' }], /2 new lines/);
  await fails(id, 'the arrow has no head', [ops[0], { ...ops[1], kind: 'line' }], /api>stock is no arrow/);
  await fails(id, 'the box stands far off', [{ ...ops[0], element: { ...(ops[0].element as Op), x: 430, y: 1700 } }, ops[1]], /stands far off/);
  await fails(id, 'the box is called otherwise', [{ ...ops[0], element: { ...(ops[0].element as Op), labels: { center: '在庫サービス管理' } } }, ops[1]], /stock is called/);
  // Keys given to the person's boxes and the box put in with layout "keep": nothing moves, it passes.
  const kept = await countOf(id, [...keys.map((k, i) => ({ op: 'update', id: `$${k}`, set: { key: `k${i}` } })), { op: 'diagram', layout: 'keep', nodes: [{ key: 'stock', label: '在庫サービス' }], edges: [{ from: 'k2', to: 'stock' }] }]);
  assert.ok(kept.pass, whyOf(kept));
});

test('names, pins, members and red are told from what is like them', () => {
  assert.deepEqual([['マイコン\n(Pico)'], ['有機EL\nディスプレイ'], ['マイコン Pico'], ['Raspberry Pi\nPico / マイコン'], ['マイコン（Rasp\nberry Pi（Pico））'], ['「マイコン」'], ['非マイコン'], ['マイコン Pico 2'], ['マイコンマイコン'], ['']].map((t) => isNamed(t, ['マイコン', '有機 EL ディスプレイ'], ['Pico', 'Raspberry Pi'])), [true, true, true, true, true, true, false, false, false, false]);
  // What nobody asked for is told, whatever its letters and wherever it stands.
  assert.deepEqual([['ゲスト（廃止）'], ['ゲスト\n使わない'], ['ゲスト', 'unused'], ['ゲスト unused'], ['ゲスト（Guest、廃止）'], ['（旧）ゲスト（Guest）'], ['ゲスト（Guest）']].map((t) => besideName(t, ['ゲスト'], ['Guest'])), [['廃止'], ['使わない'], ['unused'], ['ゲスト unused'], ['Guest、廃止'].map((t) => t.normalize('NFKC')), ['旧'], []]);
  assert.deepEqual([['提出する', 'Submit'], ['提出（しない）', 'Submit'], ['提出（Submit）', 'Submit'], ['未提出', 'Submit']].map(([t, b]) => besideTrigger(t, ['提出'], [b])), [[], ['しない'], [], ['未提出']]);
  assert.deepEqual([['gp10', 'GP1'], ['gp1', 'GP1'], ['gp1/scl', 'GP1'], ['gnd2', 'GND'], ['gpio4/sda', 'SDA'], ['13v3', '3V3']].map(([said, w]) => isPin(said, w)), [false, true, true, true, true, false]);
  assert.deepEqual(membersWrong(['+数量: int', '«entity»'], [['数量']]), []);
  assert.deepEqual(membersWrong(['数量', '数量'], [['数量']]), ['has 数量 too']);
  const box = (strokeColor: string, backgroundColor: string): DrawElement => createElement('rectangle', 0, 0, { strokeColor, backgroundColor });
  assert.deepEqual([['#e03131', '#ffc9c9'], ['#cb103d', '#feb8c0'], ['#1e1e1e', '#ffc9c9'], ['#e64980', '#ffdeeb'], ['#e03131', '#a5d8ff'], ['#1e1e1e', 'transparent']].map(([a, b]) => isRed(box(a, b))), [true, true, true, false, false, false]);
});

test('a line at a box that got a new one may shift its ends, not its bends', () => {
  const [a, b, c] = [0, 400, 800].map((x, i): DrawElement => ({ ...createElement('rectangle', x, 0, {}), id: `b${i}`, width: 100, height: 60 } as DrawElement));
  const line = (id: string, x: number, points: [number, number][], from: string, to: string): DrawElement => ({ ...createElement('arrow', x, 30, {}), id, points, startBinding: { elementId: from }, endBinding: { elementId: to } } as DrawElement);
  const added = [{ ...c }, line('new', 500, [[0, 0], [300, 0]], 'b1', 'b2')];
  const was = line('old', 100, [[0, 0], [150, 0], [150, 80], [300, 80]], 'b0', 'b1');
  const wrong = (now: DrawElement): string[] => arrangedWrong([a, b, was], [a, b, now, ...added], 1, (el) => el.id);
  assert.deepEqual(wrong({ ...was, points: [[0, 0], [150, 0], [150, 80], [300, 60]] } as DrawElement), []);
  assert.deepEqual(wrong({ ...was, points: [[0, 0], [150, 0], [150, 40], [300, 80]] } as DrawElement), ['old is not as the person left it']);
});
