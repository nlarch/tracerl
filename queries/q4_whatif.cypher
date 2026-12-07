CYPHER 25
MATCH (a:Entity)-[c:CONTACT]->(b:Entity)
WHERE NOT c.event_id IN $cut
  AND (
    ((a.sterile_from_ms IS NULL OR c.t_ms < a.sterile_from_ms)
      AND b.sterile_from_ms IS NOT NULL AND c.t_ms >= b.sterile_from_ms)
    OR
    ((b.sterile_from_ms IS NULL OR c.t_ms < b.sterile_from_ms)
      AND a.sterile_from_ms IS NOT NULL AND c.t_ms >= a.sterile_from_ms)
  )
WITH CASE WHEN (a.sterile_from_ms IS NULL OR c.t_ms < a.sterile_from_ms) THEN b ELSE a END AS root,
     c.t_ms AS t0,
     c.event_id AS root_eid
WITH collect({root: root, t0: t0, root_eid: root_eid}) AS breaches
UNWIND (CASE WHEN size(breaches) = 0 THEN [null] ELSE breaches END) AS b
WITH b.root AS src, b.t0 AS t0, b.root_eid AS root_eid
WHERE src IS NOT NULL

WITH src, t0, root_eid,
     {entity: src.id, epoch: size([rt IN (src.reset_ms + [vr IN $virtual_resets WHERE vr.entity = src.id | vr.t_ms]) WHERE rt < t0]), t: t0, chain: [root_eid]} AS f0
OPTIONAL MATCH (src)-[r1:CONTACT]-(e1:Entity)
WHERE e1.id <> src.id
  AND e1.sterile_from_ms IS NOT NULL AND r1.t_ms >= e1.sterile_from_ms
  AND r1.t_ms >= t0
  AND NOT r1.event_id IN $cut
  AND none(rt IN (src.reset_ms + [vr IN $virtual_resets WHERE vr.entity = src.id | vr.t_ms]) WHERE t0 < rt AND rt < r1.t_ms)
WITH src, f0, e1, r1,
     CASE WHEN e1 IS NULL THEN 0 ELSE size([rt IN (e1.reset_ms + [vr IN $virtual_resets WHERE vr.entity = e1.id | vr.t_ms]) WHERE rt < r1.t_ms]) END AS ep1
ORDER BY r1.t_ms ASC, r1.event_id ASC
WITH src, f0,
     [x IN collect(CASE WHEN e1 IS NULL THEN null ELSE {entity: e1.id, epoch: ep1, t: r1.t_ms, chain: f0.chain + [r1.event_id]} END) WHERE x IS NOT NULL] AS raw1
WITH src, f0,
     [k IN range(0, size(raw1) - 1) WHERE none(j IN range(0, k - 1) WHERE raw1[j].entity = raw1[k].entity AND raw1[j].epoch = raw1[k].epoch) | raw1[k]] AS f1

UNWIND (CASE WHEN size(f1) = 0 THEN [null] ELSE f1 END) AS h1
OPTIONAL MATCH (n1:Entity {id: h1.entity})-[r2:CONTACT]-(e2:Entity)
WHERE h1 IS NOT NULL
  AND e2.id <> src.id AND e2.id <> n1.id
  AND e2.sterile_from_ms IS NOT NULL AND r2.t_ms >= e2.sterile_from_ms
  AND r2.t_ms >= h1.t
  AND NOT r2.event_id IN $cut
  AND none(rt IN (n1.reset_ms + [vr IN $virtual_resets WHERE vr.entity = n1.id | vr.t_ms]) WHERE h1.t < rt AND rt < r2.t_ms)
WITH src, f0, f1, h1, e2, r2,
     CASE WHEN e2 IS NULL THEN 0 ELSE size([rt IN (e2.reset_ms + [vr IN $virtual_resets WHERE vr.entity = e2.id | vr.t_ms]) WHERE rt < r2.t_ms]) END AS ep2
ORDER BY r2.t_ms ASC, r2.event_id ASC
WITH src, f0, f1,
     [x IN collect(CASE WHEN e2 IS NULL THEN null ELSE {entity: e2.id, epoch: ep2, t: r2.t_ms, chain: h1.chain + [r2.event_id]} END) WHERE x IS NOT NULL] AS raw2
WITH src, f0, f1,
     [k IN range(0, size(raw2) - 1) WHERE none(j IN range(0, k - 1) WHERE raw2[j].entity = raw2[k].entity AND raw2[j].epoch = raw2[k].epoch) | raw2[k]] AS f2

UNWIND (CASE WHEN size(f2) = 0 THEN [null] ELSE f2 END) AS h2
OPTIONAL MATCH (n2:Entity {id: h2.entity})-[r3:CONTACT]-(e3:Entity)
WHERE h2 IS NOT NULL
  AND e3.id <> src.id AND e3.id <> n2.id
  AND e3.sterile_from_ms IS NOT NULL AND r3.t_ms >= e3.sterile_from_ms
  AND r3.t_ms >= h2.t
  AND NOT r3.event_id IN $cut
  AND none(rt IN (n2.reset_ms + [vr IN $virtual_resets WHERE vr.entity = n2.id | vr.t_ms]) WHERE h2.t < rt AND rt < r3.t_ms)
WITH src, f0, f1, f2, h2, e3, r3,
     CASE WHEN e3 IS NULL THEN 0 ELSE size([rt IN (e3.reset_ms + [vr IN $virtual_resets WHERE vr.entity = e3.id | vr.t_ms]) WHERE rt < r3.t_ms]) END AS ep3
ORDER BY r3.t_ms ASC, r3.event_id ASC
WITH src, f0, f1, f2,
     [x IN collect(CASE WHEN e3 IS NULL THEN null ELSE {entity: e3.id, epoch: ep3, t: r3.t_ms, chain: h2.chain + [r3.event_id]} END) WHERE x IS NOT NULL] AS raw3
WITH src, f0, f1, f2,
     [k IN range(0, size(raw3) - 1) WHERE none(j IN range(0, k - 1) WHERE raw3[j].entity = raw3[k].entity AND raw3[j].epoch = raw3[k].epoch) | raw3[k]] AS f3

UNWIND (CASE WHEN size(f3) = 0 THEN [null] ELSE f3 END) AS h3
OPTIONAL MATCH (n3:Entity {id: h3.entity})-[r4:CONTACT]-(e4:Entity)
WHERE h3 IS NOT NULL
  AND e4.id <> src.id AND e4.id <> n3.id
  AND e4.sterile_from_ms IS NOT NULL AND r4.t_ms >= e4.sterile_from_ms
  AND r4.t_ms >= h3.t
  AND NOT r4.event_id IN $cut
  AND none(rt IN (n3.reset_ms + [vr IN $virtual_resets WHERE vr.entity = n3.id | vr.t_ms]) WHERE h3.t < rt AND rt < r4.t_ms)
WITH src, f0, f1, f2, f3, h3, e4, r4,
     CASE WHEN e4 IS NULL THEN 0 ELSE size([rt IN (e4.reset_ms + [vr IN $virtual_resets WHERE vr.entity = e4.id | vr.t_ms]) WHERE rt < r4.t_ms]) END AS ep4
ORDER BY r4.t_ms ASC, r4.event_id ASC
WITH src, f0, f1, f2, f3,
     [x IN collect(CASE WHEN e4 IS NULL THEN null ELSE {entity: e4.id, epoch: ep4, t: r4.t_ms, chain: h3.chain + [r4.event_id]} END) WHERE x IS NOT NULL] AS raw4
WITH src, f0, f1, f2, f3,
     [k IN range(0, size(raw4) - 1) WHERE none(j IN range(0, k - 1) WHERE raw4[j].entity = raw4[k].entity AND raw4[j].epoch = raw4[k].epoch) | raw4[k]] AS f4

UNWIND (CASE WHEN size(f4) = 0 THEN [null] ELSE f4 END) AS h4
OPTIONAL MATCH (n4:Entity {id: h4.entity})-[r5:CONTACT]-(e5:Entity)
WHERE h4 IS NOT NULL
  AND e5.id <> src.id AND e5.id <> n4.id
  AND e5.sterile_from_ms IS NOT NULL AND r5.t_ms >= e5.sterile_from_ms
  AND r5.t_ms >= h4.t
  AND NOT r5.event_id IN $cut
  AND none(rt IN (n4.reset_ms + [vr IN $virtual_resets WHERE vr.entity = n4.id | vr.t_ms]) WHERE h4.t < rt AND rt < r5.t_ms)
WITH src, f0, f1, f2, f3, f4, h4, e5, r5,
     CASE WHEN e5 IS NULL THEN 0 ELSE size([rt IN (e5.reset_ms + [vr IN $virtual_resets WHERE vr.entity = e5.id | vr.t_ms]) WHERE rt < r5.t_ms]) END AS ep5
ORDER BY r5.t_ms ASC, r5.event_id ASC
WITH src, f0, f1, f2, f3, f4,
     [x IN collect(CASE WHEN e5 IS NULL THEN null ELSE {entity: e5.id, epoch: ep5, t: r5.t_ms, chain: h4.chain + [r5.event_id]} END) WHERE x IS NOT NULL] AS raw5
WITH src, f0, f1, f2, f3, f4,
     [k IN range(0, size(raw5) - 1) WHERE none(j IN range(0, k - 1) WHERE raw5[j].entity = raw5[k].entity AND raw5[j].epoch = raw5[k].epoch) | raw5[k]] AS f5

UNWIND (CASE WHEN size(f5) = 0 THEN [null] ELSE f5 END) AS h5
OPTIONAL MATCH (n5:Entity {id: h5.entity})-[r6:CONTACT]-(e6:Entity)
WHERE h5 IS NOT NULL
  AND e6.id <> src.id AND e6.id <> n5.id
  AND e6.sterile_from_ms IS NOT NULL AND r6.t_ms >= e6.sterile_from_ms
  AND r6.t_ms >= h5.t
  AND NOT r6.event_id IN $cut
  AND none(rt IN (n5.reset_ms + [vr IN $virtual_resets WHERE vr.entity = n5.id | vr.t_ms]) WHERE h5.t < rt AND rt < r6.t_ms)
WITH f0, f1, f2, f3, f4, f5, h5, e6, r6,
     CASE WHEN e6 IS NULL THEN 0 ELSE size([rt IN (e6.reset_ms + [vr IN $virtual_resets WHERE vr.entity = e6.id | vr.t_ms]) WHERE rt < r6.t_ms]) END AS ep6
ORDER BY r6.t_ms ASC, r6.event_id ASC
WITH f0, f1, f2, f3, f4, f5,
     [x IN collect(CASE WHEN e6 IS NULL THEN null ELSE {entity: e6.id, epoch: ep6, t: r6.t_ms, chain: h5.chain + [r6.event_id]} END) WHERE x IS NOT NULL] AS f6

UNWIND ([f0] + f1 + f2 + f3 + f4 + f5 + f6) AS hit
WITH hit.entity AS entity, hit.epoch AS epoch, min(hit.t) AS t_contaminated
OPTIONAL MATCH (x:Entity {id: entity})-[u:CONTACT]-(target:Entity)
WHERE target.id IN $critical_targets
  AND target.id <> x.id
  AND u.t_ms > t_contaminated
  AND NOT u.event_id IN $cut
  AND target.sterile_from_ms IS NOT NULL
  AND u.t_ms >= target.sterile_from_ms
  AND none(rt IN (x.reset_ms + [vr IN $virtual_resets WHERE vr.entity = x.id | vr.t_ms])
           WHERE t_contaminated < rt AND rt < u.t_ms)
RETURN entity,
       epoch,
       t_contaminated,
       CASE WHEN u IS NULL THEN null ELSE {entity: entity, critical_target: target.id, event_id: u.event_id, t_ms: u.t_ms} END AS protocol_breach
ORDER BY t_contaminated ASC, entity ASC
