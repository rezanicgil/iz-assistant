// What the paid model may spend in a day and in a month. The desk reads the same ledger.
import { clock, db, key } from "./core.mjs";

const scale = 1e7;
const caps = [15000000, 400000000];
const ledger = `
local now=tonumber(ARGV[1])
local midnight=tonumber(ARGV[2])
local amount=tonumber(ARGV[3])
local action=ARGV[4]
local id=ARGV[5]
local first=math.min(midnight,now-86400)
local rows=redis.call('HGETALL',KEYS[1])
local sums={0,0,0,0}
local active=0
for i=1,#rows,2 do
 local k=rows[i]
 local value=cjson.decode(rows[i+1])
 local t,n,held=value[1],value[2],value[3]
 if t<=first-1 then redis.call('HDEL',KEYS[1],k)
 else
  if held==1 and t>now-40 then active=active+1 end
  if t>now-86400 then sums[1+held]=sums[1+held]+n end
  if t>=midnight then sums[3+held]=sums[3+held]+n end
 end
end
if action=='reserve' then
 if sums[1]+sums[2]+amount>tonumber(ARGV[6]) or sums[3]+sums[4]+amount>tonumber(ARGV[7]) then return 'budget' end
 if active>=6 then return 'queue' end
 redis.call('HSET',KEYS[1],id,cjson.encode({now,amount,1}))
 redis.call('EXPIRE',KEYS[1],2851200)
elseif action=='settle' then
 local old=redis.call('HGET',KEYS[1],id)
 if old then redis.call('HSET',KEYS[1],id,cjson.encode({cjson.decode(old)[1],amount,0})) end
end
return sums`;
export async function budget(action = "stats", id = "-", amount = 0) {
  const now = clock(),
    date = new Date((now + 10800) * 1000);
  const month =
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1) / 1000 - 10800;
  const b = await db.eval(
    ledger,
    [key("budget")],
    [now, month, amount, action, id, ...caps],
  );
  if (typeof b === "string") return b;
  return {
    spent: b[0] / scale,
    reserved: b[1] / scale,
    cap: 1.5,
    month: { spent: b[2] / scale, reserved: b[3] / scale, cap: 40 },
  };
}
