// Short cards on concepts and language features. They are written by hand, so showing one costs nothing and asks nobody.
// Why one matters in a particular change is not here: that comes from the explanation.
// A pattern that never matches is for something a line alone does not show.
// Each is: title, other names, where it shows in code, what it is, what it solves, what to look for.

const CONCEPTS = [
  ['Mutex', 'lock mutual-exclusion', /\b(?:RW)?Mutex\b|\b(?:R?Lock|R?Unlock)\(\)|\bsynchronized\b|\bthreading\.R?Lock\b|\basyncio\.Lock\b/, 'A lock that only one thread or task can hold at a time.', 'Two of them changing the same data at once would mix up their work.', 'Is every access inside the lock? Is it released on every way out, also after an error?'],
  ['Transaction', 'commit rollback', /\b(?:BEGIN|COMMIT|ROLLBACK)\b|\b(?:BeginTx?|begin_transaction|transaction)\(|@Transactional\b|\btransaction\.atomic\b/, 'A group of database changes that all happen or none do.', 'A failure halfway would leave half of the changes behind.', 'Is every related change inside it? Are slow calls, such as email or HTTP, kept outside?'],
  ['Pagination', 'page paging cursor offset limit', /\bLIMIT\b|\bOFFSET\b|\b(?:page_?size|per_?page|next_?(?:page|cursor)|page_?token)\b/i, 'Handing out a long list one page at a time.', 'Loading everything at once is slow and can use up memory.', 'What happens to a page when rows are added or deleted meanwhile? Is there a highest page size?'],
  ['Cache', 'ttl caching expiry memoize', /\b(?:cache|cached|lru_cache|ttl|max-age|setex)\b/i, 'A copy of a result that is kept so it can be used again.', 'Working out or fetching the same thing again and again is slow.', 'When does the copy go out of date, and who removes it? Can one user get the copy of another?'],
  ['Idempotency', 'idempotent idempotency-key', /\bidempoten\w*/i, 'Doing something twice has the same effect as doing it once.', 'A retry after a lost answer would otherwise charge or create twice.', 'What identifies a repeat, and how long is it remembered?'],
  ['Retry and backoff', 'retry backoff exponential-backoff', /\b(?:retr(?:y|ies|ying)|backoff|max_?attempts)\b/i, 'Trying a failed call again, usually after a longer wait each time.', 'Many failures are short, and trying at once by everyone would make them worse.', 'Is it safe to repeat? Is there an end to it, and how long can it take in all?'],
  ['Rate limit', 'rate-limiting throttle throttling 429', /\brate_?limit\w*|\bthrottl\w*|\bTooManyRequests\b|\b429\b/i, 'A cap on how often something may be done in a period.', 'One caller could otherwise use up what everyone shares.', 'What is counted: a user, an address or everyone? Where is the count kept when there are several servers?'],
  ['Timeout', 'deadline', /\b(?:timeout|deadline|WithTimeout|WithDeadline)\b/i, 'The longest time that something is waited for.', 'A call that never answers would hold its place forever.', 'What happens to work that was half done? Is it shorter than the limit of the caller?'],
  ['Cancellation', 'context abort', /\bcontext\.Context\b|\bctx\.Done\(\)|\bAbort(?:Controller|Signal)\b|\bCancellationToken\b/, 'A signal that the result is no longer wanted.', 'Work would go on for someone who has left.', 'Is the signal passed on to every slow call?'],
  ['Hash', 'sha256 digest checksum fingerprint', /\b(?:sha-?(?:1|256|512)|md5|blake2\w*|digest)\b/i, 'A short fingerprint of data. The same data always gives the same one, and it cannot be turned back.', 'Comparing or looking up something without keeping the original.', 'For passwords a plain hash is too fast: they need bcrypt, scrypt or argon2.'],
  ['HMAC', 'signature signed', /\bhmac\b|\bcreateHmac\b|\bcompare_digest\b|\btimingSafeEqual\b/i, 'A fingerprint made with a secret key, so only who has the key can make it.', 'Proves that a message comes from the right sender and was not changed.', 'Is it compared in constant time? Is an old message refused?'],
  ['JWT', 'json-web-token bearer-token access-token', /\bjwt\b|\bJsonWebToken\b/i, 'A signed piece of text that says who someone is.', 'A server can check it without looking anything up.', 'Is the signature checked, and the expiry? It cannot easily be taken back before it expires.'],
  ['Presigned URL', 'signed-url presign', /\bpre-?sign\w*|\bgenerate_presigned\w*/i, 'A web address that allows one storage action for a limited time.', 'Large files can go straight to storage, without passing through the server.', 'It works for anyone who has it, and more than once, until it expires.'],
  ['Bound parameter', 'sql-injection prepared-statement parameterized-query', /\b(?:prepare|prepareStatement)\(|=\s*(?:\?|\$\d|%s|:\w+)(?=[\s"'`,;)]|$)/, 'A value that is sent to the database apart from the query text.', 'Text from a user could otherwise change the query itself.', 'Is any part of the query still built by joining strings, such as a column name?'],
  ['CORS', 'cross-origin access-control-allow-origin', /\bcors\b|Access-Control-Allow-\w+/i, 'Rules a server sends about which other sites may read its answers in a browser.', 'A page on one site could otherwise read your data on another.', 'Does it allow every site, or repeat back whatever site asks? It limits browsers only.'],
  ['CSRF', 'cross-site-request-forgery samesite', /\bcsrf\w*|\bxsrf\w*|\bSameSite\b/i, 'Another site making your browser send a request with your sign-in.', 'A token or a cookie rule stops requests that did not start on the real site.', 'Is every request that changes something covered?'],
  ['Content Security Policy', 'csp', /Content-Security-Policy|\bcsp\b/i, 'A list of what a page may load and run.', 'Limits the damage when somebody gets their own script into the page.', 'Does it allow inline scripts or every address?'],
  ['Middleware', 'interceptor filter', /\bmiddlewares?\b|\binterceptors?\b/i, 'Code that every request passes through before, and often after, its handler.', 'Sign-in, logging or limits need not be repeated in each handler.', 'The order matters. Can anything answer before this one runs?'],
  ['Webhook', 'callback-url', /\bwebhooks?\b/i, 'Another system calling yours when something happens there.', 'You need not keep asking whether there is news.', 'Is the sender proven? The same event can come twice, or in the wrong order.'],
  ['Queue', 'job worker message-queue background-job', /\b(?:enqueue|dequeue|queue|sqs|rabbitmq|kafka|celery)\b/i, 'A line of work that is done later, by someone else.', 'The caller need not wait, and bursts are spread out.', 'What happens when a job fails, runs twice, or waits for hours?'],
  ['Migration', 'schema-change alter-table', /\b(?:ALTER|CREATE|DROP)\s+TABLE\b|\bmigrations?\b/i, 'A step that changes the shape of the database.', 'Every copy of the database gets the same shape, in the same order.', 'Does the old code still work while it runs? Does it lock a large table? Can it be undone?'],
  ['Database index', 'index', /\bCREATE\s+(?:UNIQUE\s+)?INDEX\b|\badd_index\b/i, 'A sorted lookup list that the database keeps beside a table.', 'Finding rows without reading the whole table.', 'Each one makes writing slower. Is it in the order the query needs?'],
  ['Upsert', 'on-conflict merge', /\bON\s+CONFLICT\b|\bON\s+DUPLICATE\s+KEY\b|\bupsert\b/i, 'Insert a row, or update it when it is already there, in one step.', 'Checking first and inserting after leaves a gap for someone else.', 'Which columns decide that it is the same row, and which are overwritten?'],
  ['Environment variable', 'env config setting', /\bos\.(?:environ|getenv|Getenv)\b|\bprocess\.env\b|\bstd::env\b/i, 'A setting that comes from outside the code.', 'The same code can run in different places, and secrets stay out of it.', 'What happens when it is missing? Is it ever written to a log?'],
  ['Race condition', 'race concurrency toctou', /\brace condition\b|\bdata race\b/i, 'The result depends on which of two things happens first.', 'Not a solution but a problem: it is rare, and hard to repeat in a test.', 'Look for a check followed by an action, with a gap in between.'],
  ['Polymorphism', 'dynamic-dispatch interface-dispatch', /\bdyn\s+\w+|\bvirtual\b/, 'The same call runs different code, depending on the value.', 'New kinds can be added without changing the caller.', 'Which code really runs here? Find where the value is made.'],
]

const JS = [
  ['async and await', 'async promise', /\b(?:async|await)\b/, 'await pauses this function until a slow result is there, while other work goes on.', 'Slow calls read from top to bottom, without nested callbacks.', 'A promise without await runs unwatched, and its error can get lost.'],
  ['Optional chaining', '', /\?\.(?=[\w[(])/, 'a?.b gives undefined when a is missing, instead of an error.', 'Saves a check at every level.', 'It can hide that something is missing that never should be.'],
  ['Nullish fallback', 'nullish-coalescing', /\?\?=?/, 'a ?? b uses b only when a is null or undefined.', 'Unlike ||, it keeps 0, false and an empty text.', ''],
  ['Destructuring', '', /\b(?:const|let|var)\s*[[{]/, 'Takes several values out of an object or array by name or place.', 'Saves repeating the object for each field.', 'A field that is not there becomes undefined.'],
  ['Arrow function', 'closure lambda', /=>/, 'A short function. It remembers the variables around it and has no "this" of its own.', 'Handy to pass a small piece of work to another function.', ''],
  ['Template text', 'template-literal', /\$\{/, 'Text in backticks in which ${...} is replaced by a value.', 'Easier to read than joining pieces.', 'The value is not escaped, so take care in HTML, SQL and shell commands.'],
]
const LANGUAGES = {
  go: { name: 'Go', shape: 'A program is a set of packages, one per folder. A name that starts with a capital letter can be used from other packages, any other name cannot. There are no classes: a type has methods, and an interface is met by having the right methods, without saying so. Errors are ordinary values that a function returns last.', cards: [
    ['Go interface', 'interface', /\binterface\b/, 'A list of methods. Any type that has them fits, without naming the interface.', 'A function can accept a real database or a test stand-in alike.', 'An interface that holds a nil pointer is itself not nil.'],
    ['Goroutine', '', /\bgo\s+(?:func\b|[\w.]+\()/, 'A function that runs at the same time as the rest, and is very cheap to start.', 'Many slow calls can wait side by side.', 'Who waits for it to end, and what stops it?'],
    ['Channel', 'chan select', /\bchan\b|<-|\bselect\s*\{/, 'A pipe through which goroutines hand each other values.', 'They share work without sharing memory.', 'Sending waits until someone receives. Nobody there means waiting forever.'],
    ['defer', '', /\bdefer\b/, 'Runs a call when the function returns, whichever way it returns.', 'Closing and unlocking stand right beside opening and locking.', 'It runs at the end of the function, not of the loop or the block.'],
    ['Error value', 'err error-wrapping', /\berr\s*!=\s*nil\b|%w|\berrors\.(?:Is|As|New)\b/, 'A failure is returned as a value, and the caller checks it.', 'Every place that can fail is visible.', 'Is it returned, or only logged? %w keeps the cause findable.'],
    ['Pointer receiver', 'receiver method', /^func\s*\(\s*\w+\s+\*\w+/, 'A method that works on the original value, not on a copy.', 'It can change the value, and does not copy a large one.', 'It can be called on nil, and then has to cope with that.'],
    ['Embedding', 'struct-embedding', /(?!)/, 'A field without a name. Its fields and methods can be used as if they were on the outer type.', 'Reuse without inheritance.', ''],
    ['Comma ok', '', /\w+\s*,\s*ok\s*:?=/, 'A second result that says whether the first one is real.', 'Tells "not there" from "there, but empty".', ''],
    ['Slice', 'append', /\bappend\(|\[\]\w+\{/, 'A view on a part of an array, with a length that can grow.', 'Lists whose size is not known beforehand.', 'Two slices can share memory, so a change in one can show in the other.'],
  ] },
  python: { name: 'Python', shape: 'Each file is a module, and a folder of them is a package. Indentation marks the blocks. Everything at the outer level runs once, when the module is first imported. Types are hints for people and tools, and are not checked while the program runs.', cards: [
    ['Decorator', '', /^\s*@\w[\w.]*/, 'A function that wraps the one below it, or registers it somewhere.', 'Routes, caching or sign-in are added without changing the function itself.', 'With several, the lowest one is applied first.'],
    ['Context manager', 'with', /\bwith\b.*:/, 'with opens something and closes it at the end of the block, also after an error.', 'Files, locks and connections are never left open.', 'What it does at the end depends on the thing: sqlite3 commits, but does not close.'],
    ['Comprehension', 'list-comprehension', /[[({][^[\](){}]*\bfor\b.+\bin\b/, 'Builds a list, dict or set from another one in a single expression.', 'Shorter than a loop that appends.', 'With round brackets it is a generator, and can be read only once.'],
    ['Generator', 'yield', /\byield\b/, 'A function that hands out one value at a time and pauses in between.', 'Long lists need not be in memory as a whole.', 'Nothing runs until someone starts reading it.'],
    ['async and await', 'asyncio coroutine', /\b(?:async|await)\b/, 'await pauses this function until a slow result is there, while other work goes on.', 'Many slow calls can wait side by side in one thread.', 'A normal slow call in between stops everything.'],
    ['Star arguments', 'args kwargs unpacking', /(?<=[(,]\s*)\*\*?[A-Za-z_]\w*/, '*args collects extra arguments in a tuple, **kwargs named ones in a dict. In a call they spread them out.', 'Passing arguments on without naming each.', 'A misspelled name goes unnoticed.'],
    ['Dataclass', 'pydantic model', /@dataclass\b|\bBaseModel\b/, 'A class described by its fields. Its constructor is written for you.', 'Saves repeating each field. Pydantic models also check the types.', 'A plain dataclass does not check types.'],
    ['Type hint', 'annotation typing', /->\s*[\w"'[]|\b(?:Optional|List|Dict|Union|Any)\[/, 'Says which type is expected.', 'Editors and checkers find mistakes before the program runs.', 'Python itself does not enforce it. Frameworks such as FastAPI do use it.'],
  ] },
  rust: { name: 'Rust', shape: 'A crate is a tree of modules, and names are private unless marked pub. Each value has one owner, and is freed when the owner goes out of scope. Others can borrow it. Data is in structs and enums, behavior in impl blocks, and shared abilities are traits. The compiler refuses code that could use freed memory or change data that others are reading.', cards: [
    ['Borrow', 'reference ownership', /&(?:'\w+\s+)?(?:mut\s+)?[a-z_]\w*|&(?:'\w+\s+)?(?:mut\s+)?(?:Self|str|\[|[A-Z])/, '& lends a value for reading, &mut lends it for changing. The owner keeps it.', 'Use without copying, and without anyone freeing it too early.', 'Either many readers or one writer at a time, never both.'],
    ['Question mark', 'result error-propagation', /\w\)?\?(?=[;.,)\s]|$)/, 'Takes the value out, or returns the error from this function at once.', 'Passing errors on without a check on every line.', 'Each one is a way out of the function.'],
    ['Result and Option', 'result option unwrap', /\b(?:Result|Option)<|\b(?:Some|Ok|Err)\(|\bunwrap\w*\(|\bexpect\(/, 'Option is a value or nothing, Result a value or an error.', 'You cannot forget that something may be missing or have failed.', 'unwrap and expect stop the thread when there is no value.'],
    ['match', 'pattern-matching', /\bmatch\b|\bif let\b|\blet else\b/, 'Picks a branch by the shape of a value, and takes it apart.', 'The compiler reports a case that was forgotten.', 'A _ branch also hides cases that are added later.'],
    ['Trait', 'impl', /\btrait\b|\bimpl\b|\bdyn\b/, 'A set of abilities that a type can have.', 'Code can work with any type that has them.', 'impl is decided when compiling, dyn while running.'],
    ['Lifetime', '', /'(?!static\b)[a-z]\w*\b(?!')/, 'A name for how long a borrowed value stays valid.', 'The compiler can prove that nothing is used after it is gone.', ''],
    ['Pin', 'future poll', /\bPin<|\bPoll::|\bFuture\b/, 'Pin promises that a value stays at its place in memory.', 'An async function can hold references into itself while it waits.', 'poll is called again and again until it says Ready.'],
    ['Arc', 'shared-ownership', /\bArc\b|\bRc\b/, 'A value with several owners. The last one frees it.', 'Sharing between threads (Arc) or within one (Rc).', 'To change it, a lock is needed inside. Two that point at each other are never freed.'],
    ['Macro', '', /\b[a-z_]\w*!\s*[([{]/, 'Code that writes code when compiling. Its name ends in !.', 'Saves repetition that a function cannot remove.', 'A search for callers can miss calls made inside one.'],
  ] },
  javascript: { name: 'JavaScript', shape: 'Each file is a module that exports names for others to import. Functions are values and can be passed around. One thread runs everything: slow work is started, and the rest goes on until its promise is ready. Types are checked only while the program runs, if at all.', cards: JS },
  typescript: { name: 'TypeScript', shape: 'JavaScript with types on top. The types are removed when compiling, so they check nothing while the program runs. Two types match when their fields match, whatever their names are. Each file is a module that exports names for others to import.', cards: [...JS,
    ['TypeScript interface', 'interface type', /\binterface\s+\w+|\btype\s+\w+.*=/, 'Names the fields a value must have.', 'Mistakes in field names show up while editing.', 'It is gone at run time. Data from outside still has to be checked.'],
    ['Union type', '', /:\s*[\w'"[\]<>]+(?:\s*\|\s*[\w'"[\]<>]+)+/, 'A value that is one of several types.', 'The compiler makes you handle each case.', ''],
    ['Type assertion', 'as cast', /\bas\s+(?!const\b)[A-Za-z{[]|\w!\.(?=\w)/, 'Tells the compiler to believe you about a type.', 'For the cases it cannot work out.', 'Nothing is converted or checked. If it is wrong, it fails later.'],
    ['Generic', 'type-parameter', /\b\w+<[A-Z]\w*(?:\s+extends\b[^>]*)?>/, 'A type that is filled in by whoever uses it.', 'One function works for many types, and keeps track of which.', ''],
  ] },
  java: { name: 'Java', shape: 'Everything is in classes, one public class per file, in packages that follow the folders. An interface says what a class can do. Checked exceptions must be caught or declared. Memory is freed by itself. Frameworks such as Spring create the objects and connect them through annotations.', cards: [
    ['Annotation', '', /^\s*@[A-Z]\w*/, 'A label on a class, method or field that tools and frameworks act on.', 'Routes, transactions or injected parts are declared in place.', 'The effect is elsewhere: search for who reads it.'],
    ['Java interface', 'interface', /\b(?:interface|implements)\b/, 'What a class can do, without saying how.', 'The caller need not know which class it gets.', ''],
    ['Try with resources', '', /\btry\s*\(/, 'Closes what is opened in the brackets at the end, also after an error.', 'Files and connections are never left open.', ''],
    ['Stream', '', /\.stream\(\)|\.collect\(/, 'A chain of steps over a list, such as filter and map.', 'Says what should come out, not how to loop.', 'Nothing runs until the last step asks for a result.'],
    ['Lambda', '', /->/, 'A short function without a name.', 'Handy to pass a small piece of work along.', ''],
    ['Optional', '', /\bOptional\b/, 'A value that may be missing, and says so.', 'Reminds the caller to handle that.', 'get() fails when it is empty.'],
  ] },
  cpp: { name: 'C++', shape: 'Declarations are in header files and code in source files, joined when compiling. An object is cleaned up when it goes out of scope. Templates are filled in when compiling. Much is not checked: using freed memory, or reading past the end, can do anything.', cards: [
    ['Smart pointer', 'unique_ptr shared_ptr raii', /\b(?:unique_ptr|shared_ptr|make_unique|make_shared|lock_guard|unique_lock)\b/, 'An object that owns something and releases it at the end of its scope.', 'Nothing is forgotten, also when an error skips the rest.', 'unique_ptr has one owner, shared_ptr counts them.'],
    ['Template', '', /\btemplate\s*</, 'Code with a type left open, filled in for each use.', 'One version works for many types, without cost while running.', 'Mistakes show up only for the types it is used with.'],
    ['Reference', '', /\bconst\s+[\w:<>]+\s*&|[\w>]&&?\s\w+(?=\s*[,)=;])/, '& is another name for an existing value, && for one that may be taken over.', 'Passing large values without a copy.', 'It must not outlive what it refers to.'],
    ['Move', 'std::move', /\bstd::move\b/, 'Hands the contents of one object to another, instead of copying.', 'Fast for large things.', 'The old object is left empty or undefined. Is it used again?'],
  ] },
}
for (const [id, same] of Object.entries({ typescriptreact: 'typescript', javascriptreact: 'javascript' })) LANGUAGES[id] = LANGUAGES[same]

const card = ([title, names, where, what, solves, look]) => ({ title, names: [title, ...names.split(' ')].map(key).filter(Boolean), where, what, solves, look })
const key = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '')
const concepts = CONCEPTS.map(card)
const language = id => LANGUAGES[id] && { name: LANGUAGES[id].name, shape: LANGUAGES[id].shape, cards: LANGUAGES[id].cards.map(card) }

// The card for a place in a line: the shortest match around it, so that the most exact one wins.
function at(line, column, id) {
  let best
  if (line.length > 2000) return
  for (const c of [...(language(id)?.cards || []), ...concepts]) for (const m of line.matchAll(new RegExp(c.where.source, 'g' + c.where.flags.replace('g', '')))) {
    if (m[0] && m.index <= column && column < m.index + m[0].length && !(best && best.length <= m[0].length)) best = { card: c, start: m.index, length: m[0].length }
  }
  return best
}
// What is in these lines: each card once, at the first line that has it.
function inLines(lines, id) {
  const found = []
  for (const c of [...(language(id)?.cards || []), ...concepts]) { const i = lines.findIndex(l => l.length <= 2000 && c.where.test(l)); if (i >= 0) found.push({ card: c, line: i }) }
  return found
}
// By the name an explanation uses, such as "mutexes" or "Go interface".
function named(name, id) {
  const k = key(name), all = [...(language(id)?.cards || []), ...concepts]
  return [k, k.replace(/s$/, ''), k.replace(/es$/, '')].map(w => all.find(c => c.names.includes(w))).find(Boolean) || all.find(c => c.names[0].length > 4 && k.includes(c.names[0]))
}
const ENDS = { go:'go', py:'python', rs:'rust', ts:'typescript', tsx:'typescript', mts:'typescript', js:'javascript', jsx:'javascript', mjs:'javascript', cjs:'javascript', java:'java', cc:'cpp', cpp:'cpp', cxx:'cpp', hpp:'cpp' }
const languageOf = path => ENDS[/\.(\w+)$/.exec(path || '')?.[1]]

module.exports = { at, inLines, named, language, languageOf, concepts, LANGUAGES }
