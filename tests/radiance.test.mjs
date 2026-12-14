import assert from 'node:assert/strict';
import test from 'node:test';
import { jumpSteps } from '../src/gpu/jumpFlood.ts';
import { cascadeLayout, feedbackSteps, mapSize } from '../src/radiance/layout.ts';

test('cascade atlases conserve probes × directions and cover contiguous intervals', () => {
  for (const [w,h] of [[1280,720], [390,844], [3000,600], [1,1]]) {
    const [width, height] = mapSize(w,h,896);
    const levels = cascadeLayout(width,height);
    let end = 0;
    for (const l of levels) {
      assert.equal(l.probesX * l.probesY * l.bins, width * height / 4);
      assert.equal(l.near, end);
      assert.equal(l.far - l.near, 4 * l.bins);
      end = l.far;
    }
    assert.ok(end >= Math.hypot(width,height));
  }
});

test('jump flooding reaches the furthest pixel and finishes with a unit correction', () => {
  assert.deepEqual(jumpSteps(5,9),[8,4,2,1,1]);
  assert.equal(jumpSteps(768,416).reduce((a,b) => a+b),1024);
});

test('static feedback stops only after the brightest remaining bounce has decayed',()=>{
  assert.equal(feedbackSteps(0),1);
  for (const bounce of [.01,.5,.68,1]) {
    const n=feedbackSteps(bounce);
    assert.ok(n<=34);
    assert.ok((bounce*.78)**(n-1)<=.0003);
    assert.ok((bounce*.78)**(n-2)>.0003);
  }
});
