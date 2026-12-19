"""Depois de gerar os modelos no After: libera a troca de fonte no Premiere e alarga os limites dos controles."""
import glob, io, json, os, uuid, zipfile

RANGES = {'Tempo da contagem (s)': (0.2, 3), 'Casas decimais': (0, 3), 'Intervalo (s)': (0.01, 1), 'Contorno': (0, 60)}
FLAGS = (b'capPropFontEdit', b'capPropFontSizeEdit', b'capPropFontFauxStyleEdit')


def libera(data, ids):
    """Liga as opções de fonte em qualquer lugar do arquivo (mesmo tamanho em bytes) e troca o ID do modelo."""
    for f in FLAGS:
        data = data.replace(f + b'":false', f + b'":true ')
    for velho, novo in ids:
        data = data.replace(velho.encode(), novo.encode())
    return data


here = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'mogrt')
for path in glob.glob(os.path.join(here, '*.mogrt')):
    with zipfile.ZipFile(path) as z:
        files = {n: z.read(n) for n in z.namelist()}
    d = json.loads(files['definition.json'])
    for c in d['clientControls']:
        name = c['uiName']['strDB'][0]['str']
        if name in RANGES and 'max' in c:
            c['min'], c['max'] = RANGES[name]
        f = c.get('fonteditinfo')
        if f:
            f['capPropFontEdit'] = f['capPropFontSizeEdit'] = f['capPropFontFauxStyleEdit'] = True
    files['definition.json'] = json.dumps(d, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    # ID novo (uma vez só), senão o Premiere reaproveita a cópia antiga que o projeto já tem
    ids = []
    if d.get('veFont') is None:
        ids = [(d['capsuleID'], str(uuid.uuid5(uuid.UUID(d['capsuleID']), 've-font')))]
        d['veFont'] = 1
        files['definition.json'] = json.dumps(d, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    # o project.aegraphic é um zip com o .aep, que também guarda as opções de fonte
    if 'project.aegraphic' in files:
        inner = zipfile.ZipFile(io.BytesIO(files['project.aegraphic']))
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
            for n in inner.namelist():
                z.writestr(n, libera(inner.read(n), ids))
        files['project.aegraphic'] = buf.getvalue()
    files['definition.json'] = libera(files['definition.json'], ids)
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        for n, data in files.items():
            z.writestr(n, data)
    print(os.path.basename(path), [c['uiName']['strDB'][0]['str'] for c in d['clientControls']][::-1])
