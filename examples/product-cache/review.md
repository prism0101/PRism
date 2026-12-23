# PRism review: Introduce Redis caching

**Advisory: Needs investigation.** The merge decision is yours.

- 1 verification gap(s) remain

Reviewed `111111111111` → `222222222222`. Diff complete: no known gaps.

## What changed?

Product data is now read from a cache first. The database is queried only when the cache has no entry, and the result is then stored for the next reader.

**The author says:** Cache product lookups in Redis to take load off the database.

*Explanations are by `recorded` at the intermediate level, from this diff alone. They are not verified. Code excerpts are copied from the diff.*

## Code walkthrough

### 1. Product lookups try the cache first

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

Before, every call queried the database. Now a call returns the cached product if there is one. Otherwise it loads the product from the database, stores it in the cache and returns it.

**Why it matters:** The function no longer always returns the latest data. Anyone who changes a product must now think about the cached copy too.

## Design choices and trade-offs

*Inferred from the code. Ask the author for the actual reasons.*

- **Entries are stored without an expiry time**
  - Gains: The highest possible hit rate and the simplest code.
  - Costs: In the code shown, nothing removes an outdated entry, so it could be served indefinitely.
  - Alternative: Set a time to live. That suits data that may be slightly old, and it limits how long any mistake lasts.

## What you can learn

Optional learning, separate from merge requirements.

**Cache-aside.** The application, not the cache, decides what to load. It looks in the cache, falls back to the database on a miss, and fills the cache itself, as get\_product now does.

*Trade-off:* It cuts repeated database reads, but every write path has to keep the cache correct.

## What could go wrong in production?

*Scenarios to prepare for, not proven defects.*

- **Stale product data** (`app/products.py:15`)
  - When: A price is updated while the product is already cached.
  - Effect: Customers may keep seeing the old price, because this change does not make price updates clear the cached copy.
- **Cache unavailable** (`app/products.py:6`)
  - When: Redis is down or slow.
  - Effect: Product lookups may fail even though the database is healthy, unless the cache wrapper handles errors.
- **Many simultaneous cache misses** (`app/products.py:9`)
  - When: A popular product is not cached, for example after a Redis restart, and many requests arrive at once.
  - Effect: Each request queries the database, which can overload it at the worst moment.

## Findings

None. This is not a guarantee of quality.

## Before merging

Reviewer checklist (not an automated approval):

- [ ] Confirm this is still the PR head and inspect the full diff.
- [ ] Test that reading a product after a price update returns the new price. (`app/products.py:15`)
- [ ] Stop Redis in a test environment and confirm that lookups fall back to the database. (`app/products.py:6`)
- [ ] Load test with an empty cache and concurrent requests for one product. (`app/products.py:9`)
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
