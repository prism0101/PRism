# PRism review: Introduce Redis caching

**Advisory: Needs investigation.** The merge decision is yours.

- 1 verification gap(s) remain

Reviewed `111111111111` → `222222222222`. Diff complete: no known gaps.

## What changed?

get\_product becomes a cache-aside read with no expiry. The write path in update\_price is not changed to invalidate.

**The author says:** Cache product lookups in Redis to take load off the database.

*Explanations are by `recorded` at the expert level, from this diff alone. They are not verified. Code excerpts are copied from the diff.*

## Code walkthrough

### 1. Cache-aside read with no TTL

In `app/products.py`

**Before** (from line 5)

```python
    return db.get_product(product_id)
```

**After** (from line 6)

```python
    product = cache.get(product_id)
 
    if product is None:
        product = db.get_product(product_id)
        cache.set(product_id, product)
 
    return product
```

Reads go to the cache, fall through on None, then populate. There is no single-flight, no negative caching and no error handling around either cache call.

**Why it matters:** The contract weakens from read-your-writes to possibly stale without bound, for every caller. Missing products are never cached if the database returns None, so those lookups always reach it.

## Design choices and trade-offs

*Inferred from the code. Ask the author for the actual reasons.*

- **No TTL**
  - Gains: Maximum hit rate.
  - Costs: A missed invalidation never heals by itself, unless the wrapper sets a default TTL or evicts.
  - Alternative: A jittered TTL bounds staleness even when invalidation is correct, and spreads out expiry.

## What could go wrong in production?

*Scenarios to prepare for, not proven defects.*

- **Stale product data** (`app/products.py:15`)
  - When: update\_price commits while the key is cached, or between a concurrent miss and its set.
  - Effect: The old price is served with no upper bound. Invalidating on write alone leaves the read-then-set race.
- **Cache unavailable** (`app/products.py:6`)
  - When: Redis is down, or slow enough to hold request threads.
  - Effect: An optimization becomes a hard dependency unless the wrapper fails open with a short timeout.
- **Many simultaneous cache misses** (`app/products.py:9`)
  - When: A hot key is cold after a Redis restart, a flush or the first deploy.
  - Effect: Concurrent misses all reach the database, with nothing to coalesce them.

## Findings

None. This is not a guarantee of quality.

## Before merging

Reviewer checklist (not an automated approval):

- [ ] Confirm this is still the PR head and inspect the full diff.
- [ ] Test read, update, read. Then decide whether the miss race needs a versioned key or a short TTL. (`app/products.py:15`)
- [ ] Stop Redis, then add latency to it, and confirm that reads fall back within the latency budget. (`app/products.py:6`)
- [ ] Load test one hot key from an empty cache and compare database queries with the connection limit. (`app/products.py:9`)
- [ ] Resolve or document: Source or migration files changed but no test file did; existing tests may still cover this.
- [ ] Follow required CI, code owner and human approval policies.

## Verification

- unit-tests: passed (reviewed head)
- Gap: Source or migration files changed but no test file did; existing tests may still cover this.

## Changed files

1 file(s), +8 −1

- `app/products.py`: modified source file, +8 −1

## Limitations

- Only diff text was analyzed; callers, runtime behavior and repository history were not.
