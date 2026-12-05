"""Post-inspection comparison on the original swimmer window with expanded coverage."""
import json
from pathlib import Path
import sys

from PIL import Image, ImageDraw
from engine import compare, exact, lama_session, np
from masks import coverage, draw_mask
from source import HERE, MODELS, OUTPUT, box_for, load, render
sys.path.insert(0, str(HERE.parent))
from lab_core import verified_file, write_receipt


def main():
    case = next(c for c in json.loads((HERE/'cases.json').read_text())['cases'] if c['id']=='swimmer')
    manifest = json.loads((OUTPUT/'masks/locked.json').read_text())
    mask_path = verified_file(OUTPUT/'masks/swimmer.png', manifest['swimmer']['mask_sha256'])
    with Image.open(mask_path) as f:
        original = np.asarray(f).copy()
    pixels = load(Path('D:/Photos/HDR Test Images')/case['file'], False)
    x,y,r,b = box_for(case, pixels.shape[1],pixels.shape[0])
    rgb = pixels[y:b,x:r].copy()
    # Fixed once from the original source overlay, in the case's 512 coordinate grid.
    # Include the upper hair crescent and the dark water below the shirt.
    extension = {'polygons': [[[176,97],[215,61],[262,64],[318,121],[337,170],[267,201]],
                              [[65,289],[122,294],[350,353],[461,348],[470,415],[383,456],
                               [306,499],[211,501],[127,465],[66,414]]]}
    extended = np.maximum(original, coverage(draw_mask(original.shape, extension), case['mask']['feather']))
    session = lama_session(MODELS / 'removal-infill', 2)
    sheet = Image.new('RGB',(3*384,2*410),'#171717')
    draw = ImageDraw.Draw(sheet)
    rows = {}
    for n,(name,mask) in enumerate([('Original coverage',original),('Expanded hair and wake',extended)]):
        alpha = mask.astype('float32')/255
        visual = render(rgb)
        visual = Image.composite(Image.blend(visual, Image.new('RGB',visual.size,'lime'),.36),
                                 visual, Image.fromarray(mask))
        views = [('Source and footprint',visual)]
        rows[name] = {'coverage_pixels':int((mask>0).sum())}
        for method in ['inpaint','lama']:
            try:
                out,_ = compare(method,rgb,alpha,case['donor'],case.get('gain',1),session)
            except ValueError as exc:
                if method != 'inpaint' or str(exc) != 'No complete defect-free source patch in search ROI':
                    raise
                rows[name]['inpaint_refusal'] = str(exc)
                card = Image.new('RGB',(384,384),'#272727')
                ImageDraw.Draw(card).text((12,175),'Inpaint could not find a clean source patch.',fill='white')
                views.append((method,card))
                continue
            rows[name][method+'_outside_exact'] = exact(out[mask==0],rgb[mask==0])
            assert rows[name][method+'_outside_exact']
            views.append((method,render(out)))
        for i,(label,im) in enumerate(views):
            draw.text((384*i+5,410*n+5),name+' | '+label)
            sheet.paste(im.resize((384,384),Image.Resampling.LANCZOS),(384*i,410*n+24))
    sheet.save(OUTPUT/'review-swimmer.jpg',quality=94,subsampling=0)
    write_receipt(OUTPUT/'review-swimmer.json',dict(chart_coordinates=extension,source_box=[x,y,r,b],results=rows))


if __name__ == '__main__':
    main()
