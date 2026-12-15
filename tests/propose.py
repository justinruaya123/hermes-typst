"""Drive the actual two-tool MCP protocol, only against sandbox text."""
import asyncio,json,os,sys
from pathlib import Path
import mcp
async def main():
    home=Path.home()
    if not home.name.startswith('test-typst-'):raise RuntimeError('Sandbox only')
    cmd=home/'.hermes/profiles/typst/plugins/typst-companion/mcp'
    async with mcp.stdio_client(mcp.StdioServerParameters(command=str(cmd),env={'HOME':str(home)})) as pair:
        async with mcp.ClientSession(*pair) as session:
            await session.initialize();listing=await session.list_tools()
            assert {t.name for t in listing.tools}=={'get_selection','stage_edit'}
            response=await session.call_tool('get_selection',{})
            payload=json.loads(getattr(response.content[0],'text',''))
            if '--shift' in sys.argv:
                assert payload['source'].startswith('#let bodySize = 10pt')
                replacement=payload['source'].replace('#let headingSize', '// proposed\n#let headingSize').replace('12pt','20pt')
            elif '--revision' in sys.argv:
                assert payload['source']=='#let headingSize = 16pt' and payload['comment']=='Make the heading 20pt' and payload['suggestion']=='#let headingSize = 18pt',list(payload)
                replacement='#let headingSize = 20pt'
            else:
                assert payload['source'].startswith('#let bodySize = 10pt')
                replacement=payload['source'].replace('16pt','18pt').replace('12pt','20pt')
            answer=await session.call_tool('stage_edit',{'ticket':payload['ticket'],'replacement':replacement})
            assert 'Staged' in getattr(answer.content[0],'text','')
asyncio.run(main())