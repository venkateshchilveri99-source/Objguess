-- Run once in the Supabase SQL editor.
create extension if not exists fuzzystrmatch with schema extensions;
create table rooms(code text primary key, host uuid, phase text default 'lobby', secs int default 60, rounds int default 3,
 diff text default 'easy', round int default 0, turn int default -1, drawer uuid, word text, used text[] default '{}',
 ends timestamptz default now(), turn_id int default 0, banned uuid[] default '{}');
create table players(code text references rooms on delete cascade, uid uuid, name text, avatar text, seat int,
 score int default 0, correct int default 0, gained int default 0, guessed bool default false,
 seen timestamptz default now(), last_guess timestamptz default 'epoch', primary key(code,uid));
create table msgs(id bigserial primary key, code text references rooms on delete cascade, body text);
create table words(w text primary key, d text);
create table hall(name text, score int);
-- No policies: browsers cannot read or write any table directly.
alter table rooms enable row level security; alter table players enable row level security;
alter table msgs enable row level security; alter table words enable row level security; alter table hall enable row level security;

insert into words select trim(x),'easy' from unnest(string_to_array('Apple,Ball,Cat,Dog,House,Car,Sun,Moon,Chair,Table,Book,Pencil,Phone,Pizza,Ice Cream,Tree,Flower,Fish,Clock,Shoes,Bottle,Cup,Banana,Umbrella,Bicycle,Key,Bed,Door,Star,Cloud,Cake,Shirt,Train,Bus,Bird,Rabbit,Football,Glasses,Camera,Mountain,Heart,Crown,School,Hat,Candle,Spoon,Egg,Guitar,Boat',',')) x on conflict do nothing;
insert into words select x,'medium' from unnest(string_to_array('Airplane,Rainbow,Elephant,Kangaroo,Robot,Castle,Dinosaur,Helicopter,Snowman,Backpack,Lighthouse,Volcano,Football Stadium,Skateboard,Washing Machine,Toothbrush,Parachute,Telescope,Aquarium,Firefighter,Traffic Light,Windmill,Roller Coaster,Octopus,Astronaut,Shopping Cart,Treasure Chest,Dragon,Police Car,Water Bottle,Camping Tent,Popcorn Machine,Coffee Machine,Spider Web,Bowling Alley,Birthday Party,Ice Skating,Scarecrow,Hot Air Balloon,Pirate Ship,Snowboard,Chessboard,Fireworks',',')) x on conflict do nothing;
insert into words select x,'hard' from unnest(string_to_array('Microscope,Submarine,Saxophone,Pyramid,Spaceship,Hourglass,Chandelier,Stethoscope,Excavator,Typewriter,Jellyfish,Accordion,Printing Machine,Rattlesnake,Dragonfly,Dreamcatcher,Escalator,Camouflage,Mechanical Clock,Observatory,Thermometer,Compass,Skeleton,Satellite,Waterfall,Xylophone,Astronomer,Laboratory,Archaeologist,Magnifying Glass,Sewing Machine,Electric Guitar,Planetarium,Periscope,Construction Crane,Robot Vacuum,Wind Turbine,Fire Extinguisher',',')) x on conflict do nothing;

create function pick(p_code text) returns text language plpgsql security definer set search_path=public as $$
declare r rooms; x text;
begin
 select * into r from rooms where code=p_code;
 select w into x from words where (r.diff='surprise' or d=r.diff) and w<>all(r.used) order by random() limit 1;
 if x is null then
  update rooms set used=array(select w from words where w=any(used) and r.diff<>'surprise' and d<>r.diff) where code=p_code;
  select w into x from words where (r.diff='surprise' or d=r.diff) and w is distinct from r.word order by random() limit 1;
 end if;
 update rooms set used=used||x, word=x where code=p_code;
 return x;
end $$;

create function next_turn(p_code text) returns void language plpgsql security definer set search_path=public as $$
declare r rooms; p players;
begin
 select * into r from rooms where code=p_code;
 select * into p from players where code=p_code and seat>r.turn and seen>now()-interval '20 seconds' order by seat limit 1;
 if not found then
  r.round:=r.round+1;
  select * into p from players where code=p_code and seen>now()-interval '20 seconds' order by seat limit 1;
 end if;
 if r.round>r.rounds or p.uid is null then
  update rooms set phase='over' where code=p_code;
  insert into hall select name,score from players where code=p_code and score>0 order by score desc limit 1;
  return;
 end if;
 update players set guessed=false, gained=0 where code=p_code;
 delete from msgs where code=p_code;
 update rooms set phase='choose', round=r.round, turn=p.seat, drawer=p.uid, ends=now()+interval '15 seconds', turn_id=turn_id+1 where code=p_code;
 perform pick(p_code);
end $$;

create function "join"(p_code text, p_name text, p_avatar text) returns text language plpgsql security definer set search_path=public as $$
declare c text:=upper(p_code); r rooms; s int; n text:=left(trim(p_name),16);
begin
 if auth.uid() is null then raise 'Sign-in required'; end if;
 if coalesce(n,'')='' then raise 'Enter your player name'; end if;
 if c is null then
  loop
   select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789',1+floor(random()*32)::int,1),'') into c from generate_series(1,5);
   insert into rooms(code,host) values(c,auth.uid()) on conflict do nothing;
   exit when found;
  end loop;
 end if;
 select * into r from rooms where code=c for update;
 if not found then raise 'That room does not exist'; end if;
 if auth.uid()=any(r.banned) then raise 'The host removed you from this room'; end if;
 update players set name=n, avatar=left(p_avatar,4), seen=now() where code=c and uid=auth.uid();
 if not found then
  select g into s from generate_series(0,9) g where g not in(select seat from players where code=c) order by g limit 1;
  if s is null then raise 'That room is full (10/10)'; end if;
  insert into players(code,uid,name,avatar,seat) values(c,auth.uid(),n,left(p_avatar,4),s);
 end if;
 return c;
end $$;

create function act(p_code text, p_action text, p_val text) returns text language plpgsql security definer set search_path=public,extensions as $$
declare r rooms; me players; a text; b text; pts int;
begin
 select * into r from rooms where code=p_code for update;
 select * into me from players where code=p_code and uid=auth.uid();
 if me.uid is null then raise 'You are not in this room'; end if;
 if p_action='leave' then delete from players where code=p_code and uid=me.uid; return 'ok'; end if;
 if p_action='guess' then
  if r.phase<>'draw' or r.ends<=now() or r.drawer=me.uid or me.guessed then return 'no'; end if;
  if me.last_guess>now()-interval '700 milliseconds' then raise 'Slow down a little'; end if;
  update players set last_guess=now() where code=p_code and uid=me.uid;
  a:=regexp_replace(lower(left(p_val,40)),'[^a-z0-9]','','g'); b:=regexp_replace(lower(r.word),'[^a-z0-9]','','g');
  if a='' then return 'no'; end if;
  if a=b then
   pts:=50+round(150*extract(epoch from r.ends-now())/r.secs);
   update players set guessed=true, score=score+pts, gained=pts, correct=correct+1 where code=p_code and uid=me.uid;
   update players set score=score+40, gained=gained+40 where code=p_code and uid=r.drawer;
   insert into msgs(code,body) values(p_code, me.name||' guessed correctly!');
   if not exists(select 1 from players where code=p_code and uid<>r.drawer and not guessed and seen>now()-interval '20 seconds') then
    update rooms set phase='results', ends=now()+interval '12 seconds' where code=p_code;
   end if;
   return 'correct';
  end if;
  if levenshtein(a,b)<=2 then return 'close'; end if;
  if position(b in a)>0 then return 'close'; end if;
  insert into msgs(code,body) values(p_code, me.name||': '||left(p_val,40));
  return 'wrong';
 end if;
 if p_action='draw' and r.drawer=me.uid and r.phase='choose' then
  update rooms set phase='draw', ends=now()+make_interval(secs=>secs) where code=p_code;
 elsif p_action='shuffle' and r.drawer=me.uid and r.phase='choose' then perform pick(p_code);
 elsif r.host<>me.uid then raise 'Only the host can do that';
 elsif p_action='secs' and r.phase='lobby' and p_val in('30','60','90','120') then update rooms set secs=p_val::int where code=p_code;
 elsif p_action='rounds' and r.phase='lobby' and p_val in('1','2','3','5','10') then update rooms set rounds=p_val::int where code=p_code;
 elsif p_action='diff' and r.phase in('lobby','results') and p_val in('easy','medium','hard','surprise') then update rooms set diff=p_val where code=p_code;
 elsif p_action='kick' and p_val<>me.uid::text then
  delete from players where code=p_code and uid=p_val::uuid;
  update rooms set banned=banned||p_val::uuid where code=p_code;
 elsif p_action='start' and r.phase='lobby' then
  if (select count(*) from players where code=p_code and seen>now()-interval '20 seconds')<2 then raise 'You need at least 2 players'; end if;
  update players set score=0, correct=0 where code=p_code;
  update rooms set round=1, turn=-1 where code=p_code;
  perform next_turn(p_code);
 elsif p_action='next' and r.phase='results' then perform next_turn(p_code);
 elsif p_action='lobby' and r.phase='over' then update rooms set phase='lobby' where code=p_code;
 end if;
 return 'ok';
end $$;

-- Heartbeat, server clock, disconnect handling and safe state in one call.
create function sync(p_code text) returns json language plpgsql security definer set search_path=public as $$
declare r rooms; here bool;
begin
 select * into r from rooms where code=p_code for update;
 update players set seen=now() where code=p_code and uid=auth.uid();
 if not found then raise 'You are not in this room'; end if;
 if not exists(select 1 from players where code=p_code and uid=r.host and seen>now()-interval '25 seconds') then
  update rooms set host=(select uid from players where code=p_code and seen>now()-interval '20 seconds' order by seat limit 1) where code=p_code;
 end if;
 here:=exists(select 1 from players where code=p_code and uid=r.drawer and seen>now()-interval '20 seconds');
 if r.phase='choose' and not here then perform next_turn(p_code);
 elsif r.phase='choose' and r.ends<=now() then update rooms set phase='draw', ends=now()+make_interval(secs=>secs) where code=p_code;
 elsif r.phase='draw' and (r.ends<=now() or not here) then update rooms set phase='results', ends=now()+interval '12 seconds' where code=p_code;
 elsif r.phase='results' and r.ends<=now() then perform next_turn(p_code);
 end if;
 select * into r from rooms where code=p_code;
 return json_build_object('code',r.code,'me',auth.uid(),'host',r.host,'phase',r.phase,'secs',r.secs,'rounds',r.rounds,'diff',r.diff,
  'round',r.round,'drawer',r.drawer,'turn_id',r.turn_id,'left',greatest(0,extract(epoch from r.ends-now())),
  'word',case when auth.uid()=r.drawer or r.phase in('results','over') then r.word end,
  'players',(select json_agg(json_build_object('uid',uid,'name',name,'avatar',avatar,'seat',seat,'score',score,'correct',correct,'gained',gained,'guessed',guessed,'online',seen>now()-interval '20 seconds') order by seat) from players where code=p_code),
  'msgs',(select coalesce(json_agg(body order by id),'[]') from (select * from msgs where code=p_code order by id desc limit 20) m));
end $$;

create function top() returns json language sql security definer set search_path=public as
$$ select coalesce(json_agg(h),'[]') from (select name,score from hall order by score desc limit 10) h $$;

revoke execute on function pick(text), next_turn(text) from public, anon, authenticated;
