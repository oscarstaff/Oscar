import re,sys
s=open(sys.argv[1]).read()
s2=re.sub(r"  if \(now\(\) at time zone 'Australia/Sydney'\)::time between time '08:00' and time '19:30' then\n    raise exception '[^']*';\n  end if;\n","",s)
assert s2!=s
open(sys.argv[2],'w').write(s2)
