import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three/webgpu';
import { COXA, FEMUR, TIBIA, createRig, solveLeg, ground } from '../src/walker/gait.ts';

test('inverse kinematics preserves link lengths at reachable, singular and distant targets',()=>{
  const origin = new Vector3(), knee = new Vector3(), ankle = new Vector3();
  for (const goal of [new Vector3(1,-1,1), new Vector3(), new Vector3(0,-6,0), new Vector3(0,1,0)]) {
    solveLeg(origin,goal,knee,ankle);
    assert.ok(Math.abs(knee.length()-FEMUR)<1e-6);
    assert.ok(Math.abs(knee.distanceTo(ankle)-TIBIA)<1e-6);
    if (goal.length()>0.6 && goal.length()<2.6) assert.ok(ankle.distanceTo(goal)<1e-6);
  }
});

test('feet stay planted through turns and follow the sampled terrain in both gaits',()=>{
  for (const terrain of ['dunes','frost','deck']) for (const gait of ['tripod','ripple']) {
    const rig = createRig();
    rig.reset(terrain);
    rig.advance(0,0,0,0.43,1.32,gait);
    for (let i=0; i<900; i++) {
      const anchors = rig.legs.map(l=>l.swing<0 ? l.ankle.clone() : null);
      rig.advance(1/60,1.24,0.21*Math.sin(i/98),0.43,1.32,gait);
      assert.ok(rig.legs.filter(l=>l.swing<0).length>=3);
      rig.legs.forEach((l,j)=>{
        assert.ok(Math.abs(l.hip.distanceTo(l.pivot)-COXA)<1e-6);
        assert.ok(l.ankle.distanceTo(l.foot)<1e-5, 'unreachable foot in normal gait');
        assert.ok(l.ankle.y>ground(l.ankle.x,l.ankle.z,terrain));
        if (anchors[j] && l.swing<0) assert.ok(anchors[j].distanceTo(l.ankle)<1e-5);
      });
    }
  }
});

test('stopping, reversing and changing gait never lift the entire support tripod',()=>{
  const rig=createRig();
  for (let i=0;i<7200;i++) {
    const moving=i%210<90;
    const speed=i%420<210 ? 1.24 : -1.24;
    rig.advance(1/144,moving?speed:0,moving?Math.sin(i*.008)*1.15:0,.43,1.32,
      i%150<75?'tripod':'ripple');
    assert.ok(rig.legs.filter(l=>l.swing<0).length>=3);
    for (const l of rig.legs) assert.ok(l.ankle.distanceTo(l.foot)<1e-5);
  }
});
