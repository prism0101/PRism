# PRism review: Introduce Redis caching

**Advisory: Needs investigation.** The merge decision is yours.

- 1 verification gap(s) remain

Reviewed `111111111111` → `222222222222`. Diff complete: no known gaps.

## What changed?

Reading a product used to ask the database every time. Now the code first looks in a cache, which is a fast store of recent answers. It asks the database only when the cache has nothing, and then saves the answer for next time.

**The author says:** Cache product lookups in Redis to take load off the database.

*Explanations are by `recorded` at the beginner level, from this diff alone. They are not verified. Code excerpts are copied from the diff.*

## Terms used in this review

- **Cache:** A fast store that keeps copies of data, so that the slower database is asked less often.
- **Cache hit and cache miss:** A hit means the product was found in the cache. A miss means it was not, so the database is asked.
- **Stale data:** A saved copy that no longer matches the database.

## Code walkthrough

### 1. Look in the cache first, then in the database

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

Follow a request for product 42. First, cache.get(42) looks for a saved copy. If there is none, it returns None, which is what the if line checks. Only then does the code ask the database, and cache.set saves the result. The next request for product 42 finds the copy and skips the if block.

**Why it matters:** There are now two copies of a product: one in the database and one in the cache. If you change only the database, readers can still get the old copy.

## Design choices and trade-offs

*Inferred from the code. Ask the author for the actual reasons.*

- **Saved copies have no expiry time**
  - Gains: Copies are never dropped for being old, so more requests avoid the database. The code is also simpler.
  - Costs: In the code shown, nothing removes an old copy, so a wrong value could stay for a very long time.
  - Alternative: Give each copy a time limit, such as five minutes. After that, the next request loads a fresh one. This suits data that may be slightly old.

## What you can learn

Optional learning, separate from merge requirements.

**Cache-aside.** The application manages the cache itself: look in the cache, ask the database on a miss, then save the answer. You can recognize it by a get, an if for the empty case, and a set, which are the three steps in get\_product.

*Trade-off:* Reads get faster, but every piece of code that changes a product must also update or delete its saved copy.

**Cache invalidation.** This means removing or replacing a saved copy when the real data changes. Here, update\_price changes a price, and the change does not show it touching the cache.

*Trade-off:* Deleting the copy on every write keeps data fresh, but the next read is slower because it must ask the database.

## What could go wrong in production?

*Scenarios to prepare for, not proven defects.*

- **Customers see an old price** (`app/products.py:15`)
  - When: Someone changes a price after the product was already saved in the cache.
  - Effect: get\_product finds the saved copy and returns the old price. This change does not make price updates remove that copy.
- **The cache is not available** (`app/products.py:6`)
  - When: Redis, the program that holds the cache, is down or slow.
  - Effect: cache.get runs before the database is asked. If it raises an error, the lookup may fail even though the database is healthy.
- **Many requests miss the cache together** (`app/products.py:9`)
  - When: A popular product is not in the cache, for example after Redis restarts, and many people ask for it at the same moment.
  - Effect: Every one of those requests finds nothing and asks the database, which can overload it.

## Findings

None. This is not a guarantee of quality.

## Before merging

Reviewer checklist (not an automated approval):

- [ ] Confirm this is still the PR head and inspect the full diff.
- [ ] Write a test that reads a product, updates its price, reads it again, and expects the new price. (`app/products.py:15`)
- [ ] Stop Redis in a test environment, then confirm that a product still loads from the database. (`app/products.py:6`)
- [ ] Empty the cache, send many requests for one product at once, and count the database queries. (`app/products.py:9`)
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
