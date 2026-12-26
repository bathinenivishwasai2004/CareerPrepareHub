// Browser-only vocabulary. Never pass a résumé, transcript or full question to the hint API.
window.interviewVocabulary = (() => {
  // Topic, question cues, vocabulary, and optional sound-alike corrections.
  const groups = [
    ['Java', /\b(java|jvm|jdk|jre|javac|bytecode|spring boot)\b/i,
      'Java|JVM|Java virtual machine|bytecode|JDK|JRE|javac|class file|garbage collection',
      { JVM: 'JBM|J B M|jay vee em|jay bee em', bytecode: 'bitcoin|bit coin|bite code|by code|bit code|byte coat' }],
    ['Python', /\b(python|django|numpy|pandas|asyncio|cpython)\b/i,
      'Python|PyPI|NumPy|pandas|tuple|Django|Flask|asyncio|GIL|list comprehension|decorator',
      { Python: 'pie thon', NumPy: 'numb pie|num pie', Django: 'jang o', tuple: 'two pull' }],
    ['C++', /(?:\bc\+\+|\b(raii|std|smart pointer|move semantics)\b)/i,
      'C++|RAII|STL|vector|destructor|smart pointer|unique_ptr|shared_ptr|move semantics',
      { 'C++': 'see plus plus', unique_ptr: 'unique pointer|unique ptr', shared_ptr: 'shared pointer|shared ptr' }],
    ['JavaScript', /\b(javascript|ecmascript|js|promise|hoisting|event loop|closure)\b/i,
      'JavaScript|ECMAScript|DOM|JSON|async|await|closure|hoisting|promise|event loop|microtask',
      { JSON: 'jason|jay son', async: 'a sink', hoisting: 'hosting' }],
    ['OOP', /\b(oop|object.oriented|polymorphism|encapsulation|inheritance|abstraction)\b/i,
      'OOP|polymorphism|inheritance|encapsulation|abstraction|interface|overriding|overloading|SOLID',
      { OOP: 'oops|oh oh pee', polymorphism: 'poly morphism', overriding: 'over riding' }],
    ['Data Structures', /\b(data structures?|linked list|hash table|stack|queue|binary tree|heap|trie)\b/i,
      'array|linked list|stack|queue|deque|heap|trie|hash table|HashMap|LIFO|FIFO|LRU|BST',
      { queue: 'cue', deque: 'deck', trie: 'try', HashMap: 'hash map' }],
    ['Algorithms / DSA', /\b(algorithms?|dsa|complexity|binary search|dynamic programming|bfs|dfs)\b/i,
      'DSA|BFS|DFS|Big O|Dijkstra|recursion|memoization|dynamic programming|binary search|quicksort',
      { memoization: 'memorization|memo ization', Dijkstra: 'dikes tra|dykes tra', 'Big O': 'big oh|big zero' }],
    ['DBMS', /\b(dbms|database|normalization|transactions?|isolation level|primary key)\b/i,
      'DBMS|RDBMS|ACID|SQL|MVCC|normalization|foreign key|primary key|transaction|index',
      { SQL: 'sequel', DBMS: 'dee bee em ess' }],
    ['SQL', /\b(sql|mysql|postgresql|left join|group by|window function)\b/i,
      'SQL|MySQL|PostgreSQL|CTE|DDL|DML|left join|group by|subquery|foreign key|window function',
      { SQL: 'sequel', MySQL: 'my sequel|my sql', PostgreSQL: 'post gre sequel|postgres sequel|postgre sql' }],
    ['MongoDB', /\b(mongo(?:db)?|bson|mongoose|replica set)\b/i,
      'MongoDB|BSON|JSON|ObjectId|NoSQL|Mongoose|aggregation|replica set|sharding|collection',
      { MongoDB: 'mango db|mango d b|mongo d b', BSON: 'bee son', sharding: 'shading', NoSQL: 'no sequel' }],
    ['Operating Systems', /\b(operating systems?|os|deadlock|page fault|semaphore|process scheduling|virtual memory)\b/i,
      'OS|CPU|RAM|TLB|IPC|mutex|semaphore|deadlock|paging|thread|kernel|context switch',
      { kernel: 'colonel', mutex: 'mute x|new tex', semaphore: 'semi four|sema four' }],
    ['Computer Networks', /\b(computer networks?|networking|dns|tcp|udp|router|packets?|subnet|dhcp)\b/i,
      'TCP|UDP|IP|DNS|DHCP|OSI|HTTP|HTTPS|TLS|NAT|LAN|WAN|IPv4|IPv6|subnet|router',
      { TCP: 'tee see pee', DNS: 'dee en ess', UDP: 'you dee pee', 'TCP/IP': 'tcp slash ip' }],
    ['System Design', /\b(system design|distributed systems?|load balanc\w*|scalability|caching|rate limiter|microservices)\b/i,
      'CDN|CAP|SLA|SLO|QPS|cache|Redis|Kafka|sharding|load balancer|microservices|replication',
      { cache: 'cash', Redis: 'red is|reddish', Kafka: 'kafta', sharding: 'shading' }],
    ['Node.js', /\b(node\.?js|node js|express\.?js|npm|libuv)\b/i,
      'Node.js|npm|Express.js|libuv|V8|event loop|middleware|callback|async|await|JSON',
      { 'Node.js': 'note js|note j s', 'Express.js': 'express j s', async: 'a sink', JSON: 'jason' }],
    ['React', /\b(react|jsx|usestate|useeffect|react hooks?|virtual dom)\b/i,
      'React|JSX|DOM|useState|useEffect|useMemo|useRef|useCallback|Redux|props|hooks|state',
      { JSX: 'jay ess ex', Redux: 'red ducks', useEffect: 'use affect|use effects', props: 'prompts' }],
    ['Spring Boot', /\b(spring boot|spring framework|autowiring|jpa|hibernate)\b/i,
      'Spring Boot|JPA|JDBC|MVC|IoC|DTO|Hibernate|Autowired|dependency injection|beans|annotations',
      { 'Spring Boot': 'spring board|spring boat', beans: 'beams', JPA: 'jay pee ay' }],
    ['REST APIs', /\b(rest(?:ful)?|apis?|http|https|jwt|oauth|idempoten\w*)\b/i,
      'REST|API|HTTP|HTTPS|JSON|JWT|OAuth|CORS|URI|URL|CRUD|endpoint|idempotent|authentication',
      { API: 'a pee eye|a p eye', JSON: 'jason', OAuth: 'oh auth|o auth', JWT: 'jay double you tee', CORS: 'cores' }],
    ['Git & Version Control', /\b(git|github|version control|rebase|cherry.pick|pull request)\b/i,
      'Git|GitHub|GitLab|commit|branch|rebase|merge|pull request|cherry-pick|CI/CD',
      { GitHub: 'get hub', rebase: 're base|rebates', 'CI/CD': 'ci slash cd|c i slash c d' }],
    ['HR / Behavioral', /\b(hr|behaviou?ral|teamwork|conflict|stakeholders?|leadership|teammate|tell me about yourself)\b/i,
      'HR|STAR|KPI|OKR|ROI|teamwork|leadership|stakeholder|mentoring|collaboration|feedback',
      { STAR: 'star', KPI: 'kay pee eye', stakeholder: 'steak holder', teamwork: 'team work' }],
    ['Resume Based', /\b(resume|résumé|internship|portfolio|your project)\b/i,
      'résumé|internship|portfolio|project|deployment|CI/CD|AWS|Docker|Kubernetes',
      { 'CI/CD': 'ci slash cd|c i slash c d', Kubernetes: 'kuber net ease|kuber netties' }],
  ];

  const compact = new Map(Object.entries({
    Java: [[/\bbyte[ -]code\b/gi, 'bytecode']],
    JavaScript: [[/\bjava script\b/gi, 'JavaScript']],
    'C++': [[/\bc plus plus\b/gi, 'C++']],
    MongoDB: [[/\bmongo db\b/gi, 'MongoDB']],
    'Node.js': [[/\bnode (?:js|j s)\b/gi, 'Node.js']],
    React: [[/\buse (state|effect|memo|ref|callback)\b/gi, (_, hook) => 'use' + hook[0].toUpperCase() + hook.slice(1).toLowerCase()]],
    'Git & Version Control': [[/\bgit hub\b/gi, 'GitHub']],
  }));

  return function vocabulary(question, topic, session) {
    const selected = session?.selectedTopics || [];
    const label = topic && !/^(general|other|technical)$/i.test(topic) ? topic :
      (selected.length === 1 ? selected[0] : '');
    const context = label + ' ' + question;
    const active = groups.filter(([name, cue]) => name === label || cue.test(context) ||
      (name === 'HR / Behavioral' && ['HR', 'Technical + HR'].includes(session?.interviewType)) ||
      (name === 'Resume Based' && session?.interviewType?.startsWith('Resume')));
    const hints = new Set();
    const formats = [];
    const choices = [];
    for (const [name, , terms, aliases] of active) {
      for (const term of terms.split('|')) hints.add(term);
      formats.push(...(compact.get(name) || []));
      for (const [term, variants] of Object.entries(aliases)) {
        // Only fixed vocabulary above is compiled, never user-supplied topic text.
        choices.push([new RegExp('\\b(?:' + variants + ')\\b', 'gi'), term]);
      }
    }
    // Custom topics are literal hints. Do not infer alternate meanings for them.
    for (const item of selected) {
      if (typeof item === 'string' && item.trim() && item.length <= 60 && !groups.some(([name]) => item === name) &&
          (!label || item === label || question.toLowerCase().includes(item.toLowerCase()))) hints.add(item);
    }
    const initials = [...hints].filter(term => /^[A-Z]{2,6}$/.test(term));
    for (const term of initials.sort((a, b) => b.length - a.length)) {
      // Require spelled-out letters so ordinary words such as "rest" stay intact.
      const separator = ['JVM', 'JDK', 'JRE'].includes(term) ? '[.\\s-]*' : '[.\\s-]+';
      formats.push([new RegExp('\\b' + [...term].join(separator) + '\\b', 'gi'), term]);
    }
    return { hints: [...hints].slice(0, 40), formats, choices };
  };
})();
