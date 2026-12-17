import test from 'node:test';
import assert from 'node:assert/strict';
import { createReefTransition } from './livingReefTransition.mjs';
const flush = () => new Promise(resolve => setImmediate(resolve));
const advance = (fade, duration) => { for(let t=0;t<duration;t+=.05)fade.update(.05); };

test('arena replacement stays hidden until its asynchronous content is ready', async () => {
  let ready, commits=0;
  const fade=createReefTransition({commit:()=>{commits++;return new Promise(resolve=>{ready=resolve;});}});
  fade.request();advance(fade,.4);await flush();
  assert.equal(commits,1);assert.equal(fade.phase,'loading');
  assert.equal(fade.update(10),1);
  ready();await flush();assert.equal(fade.phase,'in');
  advance(fade,.7);assert.equal(fade.active,false);assert.equal(fade.update(0),0);
});

test('rapid selection changes coalesce and never reveal an obsolete loaded scene', async () => {
  const resolvers=[];let selected='reef';const committed=[];
  const fade=createReefTransition({commit:()=>{committed.push(selected);return new Promise(resolve=>resolvers.push(resolve));}});
  fade.request();selected='deep';fade.request();advance(fade,.4);await flush();
  assert.deepEqual(committed,['deep']);
  selected='open-ocean';fade.request();resolvers.shift()();await flush();
  assert.equal(fade.update(.01),1);await flush();assert.deepEqual(committed,['deep','open-ocean']);
  resolvers.shift()();await flush();advance(fade,.7);assert.equal(fade.active,false);
});

test('reduced motion skips travel while retaining the asynchronous loading barrier', async () => {
  const fade=createReefTransition({commit:()=>{}});
  fade.request();assert.equal(fade.update(0,true),1);await flush();
  assert.equal(fade.update(0,true),0);assert.equal(fade.active,false);
});

test('failed and disposed transitions cannot leave a permanent veil', async () => {
  const errors=[];
  const fade=createReefTransition({commit:()=>Promise.reject(new Error('load failed')),onError:error=>errors.push(error.message)});
  fade.request();fade.update(0,true);await flush();fade.update(0,true);
  assert.deepEqual(errors,['load failed']);assert.equal(fade.active,false);
  fade.request();fade.dispose();assert.equal(fade.update(1),0);assert.equal(fade.active,false);
  let lateCommit=0;
  const removed=createReefTransition({commit:()=>{lateCommit++;}});
  removed.request();removed.update(0,true);removed.dispose();await flush();assert.equal(lateCommit,0);
});
