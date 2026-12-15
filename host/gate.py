from urllib.parse import urlsplit
import re

def project(url: str) -> str:
    u=urlsplit(url)
    m=re.fullmatch(r'/project/([a-zA-Z0-9_-]{1,100})/?',u.path)
    if u.scheme!='https' or u.netloc!='typst.app' or not m:
        raise ValueError('Open a Typst project first.')
    return m[1]

def capabilities(native: bool, inference: bool, grant: bool) -> dict[str,bool]:
    return {'native':native,'model':inference,'chat':native and inference and grant,'sync':False,'automatic_edits':False}