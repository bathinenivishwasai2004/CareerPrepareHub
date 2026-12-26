// Each row is ordered by difficulty. Only standard technical interviews use
// these openers. Follow-ups still use the saved question and spoken answer.
const questions = new Map([
  ['Java', [
    'What does the JVM do when you run a Java program?',
    'When would you override both equals and hashCode in Java, and why?',
    'How would you investigate a Java service whose heap keeps growing after garbage collection?',
  ]],
  ['Python', [
    'How does a tuple differ from a list in Python?',
    'Why can a mutable default argument cause unexpected results across Python function calls?',
    'How would you choose between threads, processes and asyncio for a Python data pipeline?',
  ]],
  ['C++', [
    'How does a reference differ from a pointer in C++?',
    'How does RAII help prevent resource leaks when an exception is thrown?',
    'How would you design a move-only wrapper for a file descriptor in C++?',
  ]],
  ['JavaScript', [
    'How do let and const differ in JavaScript?',
    'How can a closure keep a variable accessible after its outer function returns?',
    'How does the event loop order promise callbacks, timers and synchronous code?',
  ]],
  ['OOP', [
    'What is encapsulation? Give an example from a class you might write.',
    'When would you choose composition over inheritance?',
    'How would you redesign a class hierarchy where a subclass violates the contract of its parent?',
  ]],
  ['Data Structures', [
    'How does a stack differ from a queue?',
    'How does a hash table handle two keys that map to the same bucket?',
    'Which data structures would you combine to implement an LRU cache with constant-time lookups and updates?',
  ]],
  ['Algorithms / DSA', [
    'Why does binary search need sorted input?',
    'How would you find the longest substring without repeated characters in linear time?',
    'How would you find shortest paths in a graph with negative edge weights and detect negative cycles?',
  ]],
  ['DBMS', [
    'What is a primary key and why should it be unique?',
    'How does an index speed up reads, and what does it cost on writes?',
    'How could two concurrent transactions cause write skew, and how would you prevent it?',
  ]],
  ['SQL', [
    'What does a WHERE clause do in SQL?',
    'How would you find customers who have never placed an order using a LEFT JOIN?',
    'How would you use a window function to find the top three distinct salaries in each department, including ties?',
  ]],
  ['MongoDB', [
    'How does a MongoDB document relate to a collection?',
    'When would you embed related documents instead of storing references?',
    'How would you choose a shard key for a write-heavy, multi-tenant application?',
  ]],
  ['Operating Systems', [
    'What is the difference between a process and a thread?',
    'What conditions can cause a deadlock, and how can you break one of them?',
    'How would you diagnose and reduce memory thrashing under heavy load?',
  ]],
  ['Computer Networks', [
    'What role does DNS play when you open a website?',
    'When would you choose UDP over TCP and what trade-off would you accept?',
    'How would you distinguish packet loss from server processing delays in a slow HTTPS request?',
  ]],
  ['System Design', [
    'What does a load balancer do?',
    'How would you design a URL shortener that handles many more reads than writes?',
    'How would you design a distributed rate limiter that tolerates a regional outage?',
  ]],
  ['Node.js', [
    'Why is asynchronous file access useful in a Node.js server?',
    'What happens to other requests when a Node.js route performs a long synchronous calculation?',
    'How would you handle backpressure when streaming a large file to a slow client in Node.js?',
  ]],
  ['React', [
    'How do props differ from state in React?',
    'Why does React need stable keys when rendering a list that can be reordered?',
    'How would you prevent stale responses from overwriting newer results in a React search component?',
  ]],
  ['Spring Boot', [
    'What is dependency injection in Spring Boot?',
    'How does Spring Boot decide which beans to create through auto-configuration?',
    'Why might a call to a transactional method inside the same Spring bean bypass transaction management?',
  ]],
  ['REST APIs', [
    'How do GET and POST typically differ in a REST API?',
    'What makes an HTTP operation idempotent, and why does that matter for retries?',
    'How would you prevent lost updates when two clients edit the same REST resource concurrently?',
  ]],
  ['Git & Version Control', [
    'How does a Git commit differ from a push?',
    'When would you use rebase instead of merge, and what happens to commit history?',
    'How would you use git bisect to isolate a regression when some revisions cannot be built?',
  ]],
  ['HR / Behavioral', [
    'Tell me about a time you learned a new tool to finish a task.',
    'How did you resolve a disagreement with a teammate about a technical decision?',
    'Describe a time you balanced a delivery deadline against a serious technical risk. What was the outcome?',
  ]],
]);

export function pickOpener(topics, difficulty) {
  const candidates = topics.filter(topic => questions.has(topic));
  if (!candidates.length) return null;
  const topic = candidates[Math.floor(Math.random() * candidates.length)];
  const index = ['Beginner', 'Intermediate', 'Advanced'].indexOf(difficulty);
  if (index < 0) return null;
  return { nextQuestion: questions.get(topic)[index], topic, difficulty: ['easy', 'medium', 'hard'][index] };
}
