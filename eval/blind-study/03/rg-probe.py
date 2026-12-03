from pathlib import Path
import tempfile, subprocess, sys
exe=Path('target/debug/rg').resolve()
with tempfile.TemporaryDirectory() as d:
    p=Path(d)
    for name in ['middle','last','first','has\nnewline']:
        (p/name).write_text('hit\n')
    (p/'text').write_bytes(b'middle\r\n')
    (p/'zero').write_bytes(b'has\nnewline\x00last')
    (p/'empty').touch()
    def probe(args,data=None):
        r=subprocess.run([exe,'--no-config',*args],cwd=d,input=data or b'',capture_output=True)
        print('arguments',repr(args),'exit',r.returncode,'stdout',repr(r.stdout),'stderr',repr(r.stderr))
    if sys.argv[1]=='order':
        probe(['hit','-j1','-l0','first','--in','text','--in0','zero'])
    if sys.argv[1]=='stream':
        probe(['hit','-l','--in','-'], b'last\n')
        probe(['hit','--in','-','-'], b'last\n')
        probe(['hit','-','-'], b'hit\n')
    if sys.argv[1]=='empty':
        probe(['hit','--in','empty'])
        probe(['hit','--in','zero'])
