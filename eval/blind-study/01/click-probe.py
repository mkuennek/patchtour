import sys
sys.path.insert(0,"src")
import click
from click.testing import CliRunner
click.core._ = lambda msg: {"sub help":"application translation", "deprecated":"old"}.get(msg, msg)
@click.group()
def group(): pass
@group.command(deprecated="use new", help="sub help")
def sub(): pass
for command in (group, sub):
    r = CliRunner().invoke(command, ["--help"])
    assert r.exit_code == 0, r.exception
    print(r.output)
