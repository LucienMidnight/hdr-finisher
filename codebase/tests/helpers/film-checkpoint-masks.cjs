'use strict';

const { randomUUID } = require('node:crypto');
const { HDRMaskExpression } = require('../../frontend/mask-expression.js');

function filmCheckpointMask(kind) {
  const leaf = type => HDRMaskExpression.createExpression(type, randomUUID);
  const gradient = () => {
    const mask = leaf('linear_gradient');
    Object.assign(mask.leaf, { start: { x: .15, y: .23 }, end: { x: .84, y: .71 }, gradient_fan: .25 });
    return mask;
  };
  const luma = () => {
    const mask = leaf('luminance_range');
    Object.assign(mask.leaf, { full_end_ev: 1.5, reference_end_ev: 2.5, fade_out_end_ev: 4, mask_feather: .003 });
    return mask;
  };
  if (kind === 'gradient') return gradient();
  if (kind === 'luma') return luma();
  if (kind === 'composed') return {
    id: randomUUID(), enabled: true, operator: 'union', leaf: null, children: [gradient(), luma()], inverted: false,
  };
  if (kind !== 'brush' && kind !== 'erase') throw Error(`Unknown Film checkpoint mask: ${kind}`);
  const mask = leaf('brush');
  mask.leaf.mask_feather = .025;
  mask.leaf.strokes = [{ radius: .16, hardness: .3, flow: .8, opacity: .9, erase: false,
    points: [{ x: .15, y: .23 }, { x: .60, y: .52 }, { x: .88, y: .8 }] }];
  if (kind === 'erase') {
    mask.leaf.strokes[0].points.push({ x: .98, y: .98 });
    mask.leaf.strokes.push({ radius: .16, hardness: .8, flow: 1, opacity: 1, erase: true,
      points: [{ x: .83, y: .78 }, { x: .97, y: .95 }] });
  }
  return mask;
}

module.exports = { filmCheckpointMask };
