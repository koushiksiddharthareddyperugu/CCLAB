'use strict';
/* Question bank for the Technical Aptitude quizzes. Server-side only: correct answers never reach the browser. */
const QS=[
  {
    q:"An undirected weighted graph has V vertices and E edges. Kruskal's algorithm sorts the edges, then uses a disjoint-set structure to avoid adding edges that form cycles.\nWhat is its typical time complexity?",
    opts:["O(V^2)","O(E log E)","O(V+E)","O(E^2)"],
    ans:1
  },
  {
    q:"A node is inserted at the head of a singly linked list containing n nodes.\nWhat are the time and extra-space complexities, assuming node allocation succeeds?",
    opts:["O(n) time, O(1) extra space","O(1) time, O(1) extra space","O(1) time, O(n) extra space","O(n) time, O(n) extra space"],
    ans:1
  },
  {
    q:"A BFS implementation marks vertices as visited only when they are removed from the queue.\nWhat problem can this cause in a graph where multiple vertices point to the same unvisited neighbor?",
    opts:["It may enqueue that neighbor more than once.","It will always miss the source vertex.","It will sort the vertices by label.","It changes the traversal time to O(V^3) for every graph."],
    ans:0
  },
  {
    q:"Which statement about greedy algorithms is correct?",
    opts:[
      "They always solve every optimization problem optimally.",
      "They make locally best choices; optimality requires suitable properties such as the greedy-choice property.",
      "They must use memoization to avoid repeated subproblems.",
      "They always have O(log n) time complexity."
    ],
    ans:1
  },
  {
    q:"What are the time and space complexities of the standard Floyd-Warshall algorithm for all-pairs shortest paths on a graph with V vertices?",
    opts:["O(V^2) time, O(V) space","O(V^3) time, O(V^2) space","O(V+E) time, O(V+E) space","O(V log V) time, O(V^2) space"],
    ans:1
  },
  {
    q:"Why are B-trees useful for storing large ordered data sets?",
    opts:[
      "They keep all keys in a single linked list.",
      "Their multiway branching can keep tree height low, reducing the number of node accesses.",
      "They guarantee that each node has exactly two children.",
      "They store keys in heap order, so the minimum is always at the root."
    ],
    ans:1
  },
  {
    q:"What are the two key characteristics that often make a problem suitable for dynamic programming?",
    opts:[
      "Pointer manipulation and dynamic memory allocation",
      "Overlapping subproblems and optimal substructure",
      "A complete graph and nonnegative edge weights",
      "A balanced tree and sorted input"
    ],
    ans:1
  },
  {
    q:"For a chain of n matrices, standard dynamic programming considers every possible split for each subchain.\nWhat is the usual time complexity?",
    opts:["O(n)","O(n^2)","O(n^3)","O(2^n)"],
    ans:2
  },
  {
    q:"A program defines:",
    code:"struct Node {\n    int key;\n    struct Node *left;\n    struct Node *right;\n};\n\nstruct Node *n = malloc(sizeof(struct Node *));",
    prompt:"What is the main problem?",
    opts:[
      "It allocates space for a pointer, which may be too small for the whole node.",
      "It allocates enough space but initializes the pointers to non-NULL.",
      "malloc cannot allocate memory for a structure.",
      "The expression is valid only for a B-tree."
    ],
    ans:0
  },
  {
    q:"Assume an undirected graph has edges 0-1, 0-2, and 1-3. Its adjacency lists are visited in ascending vertex order.\nThe following recursive DFS starts at 0:",
    code:"void dfs(int v) {\n    visited[v] = 1;\n    printf(\"%d \", v);\n\n    for (int i = 0; i < degree[v]; i++) {\n        int u = adj[v][i];\n        if (!visited[u]) {\n            dfs(u);\n        }\n    }\n}",
    prompt:"What is printed?",
    opts:["0 1 3 2","0 2 1 3","1 0 2 3","0 1 2 3"],
    ans:0
  }
];
const EXTRA10=[
  {
    q:"What property distinguishes an AVL tree from an ordinary binary search tree?",
    opts:[
      "Every node has exactly two children.",
      "Its left and right subtree heights differ by at most one at every node.",
      "Its keys are stored in a heap order.",
      "All leaves have the same depth."
    ],
    ans:1
  },
  {
    q:"Binary search is applied to a sorted array of n elements.\nHow many comparisons are needed in the worst case, asymptotically?",
    opts:["O(1)","O(log n)","O(n)","O(n log n)"],
    ans:1
  },
  {
    q:"The following C function inserts a node at the end of a circular singly linked list.\nThe list is represented by tail; an empty list has tail == NULL.",
    code:"struct Node {\n    int data;\n    struct Node *next;\n};\n\nstruct Node *append(struct Node *tail, int x) {\n    struct Node *n = malloc(sizeof *n);\n    if (n == NULL) return tail;\n\n    n->data = x;\n\n    if (tail == NULL) {\n        n->next = n;\n        return n;\n    }\n\n    n->next = tail->next;\n    tail->next = n;\n    return n;\n}",
    prompt:"Which statement is correct?",
    opts:[
      "For a nonempty list, the function inserts n at the head and returns the old tail.",
      "For a nonempty list, it inserts n after the old tail, making n the new tail.",
      "For an empty list, it creates a self-loop but loses the node.",
      "It is incorrect because malloc must allocate sizeof(struct Node *)."
    ],
    ans:1
  },
  {
    q:"What is the worst-case time complexity of QuickSort when the pivot is always chosen as the smallest or largest element?",
    opts:["O(n)","O(n log n)","O(n^2)","O(log n)"],
    ans:2
  },
  {
    q:"Which of the following is NOT one of the four necessary conditions for a deadlock to occur in an operating system?",
    opts:[
      "Mutual exclusion",
      "Hold and wait",
      "Preemption",
      "Circular wait"
    ],
    ans:2
  },
  {
    q:"In a relational database, a relation is in Boyce-Codd Normal Form (BCNF) if for every nontrivial functional dependency X -> Y:",
    opts:[
      "Y is a prime attribute.",
      "X is a superkey.",
      "X has no transitive dependencies.",
      "Y is a candidate key."
    ],
    ans:1
  },
  {
    q:"Which sequence of messages correctly represents the TCP three-way handshake used to establish a connection?",
    opts:[
      "SYN, ACK, FIN",
      "SYN, SYN-ACK, ACK",
      "ACK, SYN-ACK, SYN",
      "FIN, ACK, SYN"
    ],
    ans:1
  },
  {
    q:"In a hash table of size m storing n keys using separate chaining with uniform hashing, what is the expected time complexity of an unsuccessful search?",
    opts:["O(1 + n/m)","O(log n)","O(n)","O(m)"],
    ans:0
  },
  {
    q:"Which data structure is primarily used to evaluate a postfix expression and convert an infix expression to postfix?",
    opts:["Queue","Stack","Priority Queue","Trie"],
    ans:1
  },
  {
    q:"In virtual memory management, when does a page fault occur?",
    opts:[
      "When a referenced page is already in main memory",
      "When a referenced page is not currently loaded in physical RAM",
      "When the TLB cache hits on every instruction",
      "When a process finishes execution normally"
    ],
    ans:1
  }
];

const JAN2027_QS=[
  {
    q:"Using Kahn's algorithm (BFS with in-degrees) on a directed graph with V vertices and E edges, which condition proves the graph contains at least one cycle?",
    opts:[
      "The queue initially contains more than one vertex.",
      "Total vertices popped from the queue is strictly less than V.",
      "An edge connects two vertices of equal out-degree.",
      "Some vertex has out-degree 0."
    ],
    ans:1
  },
  {
    q:"N jobs with processing times t_0, t_1, ..., t_{N-1} all arrive at t = 0 on a single non-preemptive machine. Which scheduling order guarantees minimum total waiting time?",
    opts:[
      "Longest processing time first",
      "Shortest processing time first",
      "First-Come First-Served regardless of duration",
      "Round-Robin with quantum = 1"
    ],
    ans:1
  },
  {
    q:"In 0/1 Knapsack with N items and capacity W, why does the 1D space-optimized loop iterate capacity c backwards from W down to w[i]?",
    opts:[
      "To make the inner loop run in O(log W) time",
      "To ensure each item is considered at most once instead of unbounded times",
      "To preserve the lexicographic order of chosen weights",
      "Because backward iteration avoids integer overflow"
    ],
    ans:1
  },
  {
    q:"In the Coin Change 'number of combinations' problem (order of coins does NOT matter), how must the DP loops be nested?",
    opts:[
      "Outer loop over amounts 1..S, inner loop over coins",
      "Outer loop over coins, inner loop forward over amounts coin..S",
      "Outer loop over coins, inner loop backward over amounts S..coin",
      "Both loops can be swapped with identical results"
    ],
    ans:1
  },
  {
    q:"Consider an unweighted connected graph with V vertices and E edges represented by adjacency lists. What is the time complexity of finding the farthest vertex from a source vertex s using BFS?",
    opts:["O(V * E)","O(V + E)","O(V^2 log V)","O(E log V)"],
    ans:1
  },
  {
    q:"In a binary max-heap storing n elements, what are the worst-case time complexities of inserting a new element and reading (peeking) the maximum element?",
    opts:[
      "Insert O(1), Peek O(log n)",
      "Insert O(log n), Peek O(1)",
      "Insert O(n), Peek O(1)",
      "Insert O(log n), Peek O(log n)"
    ],
    ans:1
  },
  {
    q:"For the 'Boats to Save People' greedy algorithm (max 2 people per boat, limit L), what is the overall time complexity dominated by?",
    opts:[
      "Two-pointer scan taking O(N log N)",
      "Sorting the N weights in O(N log N), followed by an O(N) two-pointer pass",
      "Dynamic programming over weights taking O(N * L)",
      "Priority queue pairing taking O(N^2)"
    ],
    ans:1
  },
  {
    q:"What is the time complexity of reversing a singly linked list of n nodes in place using three pointers (prev, curr, next)?",
    opts:[
      "O(n) time, O(n) extra space",
      "O(n) time, O(1) extra space",
      "O(n log n) time, O(1) extra space",
      "O(1) time, O(1) extra space"
    ],
    ans:1
  },
  {
    q:"In the 'Next Greater Element' problem on an array of length N, which data structure solves it in O(N) time?",
    opts:["Min-Heap","Monotonic Stack","Hash Set","Disjoint Set Union"],
    ans:1
  },
  {
    q:"When counting connected components (such as 'Biggest Friend Group' or 'Island Clusters') using Disjoint Set Union with path compression and union by rank, what is the amortized time per operation?",
    opts:[
      "O(alpha(N)) — effectively constant",
      "O(log^2 N)",
      "O(N)",
      "O(sqrt(N))"
    ],
    ans:0
  },
  {
    q:"Why does rotating an array of length N right by K steps start by computing K = K % N?",
    opts:[
      "Because rotating by N steps restores the original array",
      "Because array indices cannot store values greater than N",
      "To convert right rotation into binary search",
      "Because K % N avoids copying negative integers"
    ],
    ans:0
  },
  {
    q:"What will the following C snippet print?",
    code:"int a[] = {2, 4, 6, 8};\nint *p = a + 1;\nprintf(\"%d %d\", *p, *(p + 2));",
    prompt:"Choose the output printed to stdout:",
    opts:["2 6","4 8","4 6","2 8"],
    ans:1
  },
  {
    q:"Which of the following recurrence relations describes standard 0-1 climbing/Fibonacci-style stairs where you can step 1, 2, or 3 rungs at a time?",
    opts:[
      "dp[i] = dp[i-1] * dp[i-2] * dp[i-3]",
      "dp[i] = dp[i-1] + dp[i-2] + dp[i-3]",
      "dp[i] = min(dp[i-1], dp[i-2], dp[i-3])",
      "dp[i] = dp[i/3] + 1"
    ],
    ans:1
  },
  {
    q:"Why can Dijkstra's shortest-path algorithm fail if a graph contains negative edge weights?",
    opts:[
      "Priority queues cannot store negative integers.",
      "Once a vertex is finalized with the greedy minimum distance, a later negative edge could provide a still-shorter path.",
      "Adjacency lists ignore negative weights.",
      "BFS always runs faster on negative graphs."
    ],
    ans:1
  },
  {
    q:"In a DBMS, which SQL clause is used to filter aggregated groups AFTER GROUP BY has been computed?",
    opts:["WHERE","HAVING","DISTINCT","ORDER BY"],
    ans:1
  },
  {
    q:"In a relational table R(A, B, C) with candidate key (A, B), if non-prime attribute C depends only on A (A -> C), which normal form is violated?",
    opts:["1NF","2NF","Only BCNF, not 2NF","None — it is already in 3NF"],
    ans:1
  },
  {
    q:"Which CPU scheduling algorithm can suffer from 'convoy effect' when one long CPU-bound burst arrives ahead of many short I/O-bound bursts?",
    opts:[
      "Shortest Remaining Time First (SRTF)",
      "First-Come First-Served (FCFS)",
      "Preemptive Priority Scheduling",
      "Multilevel Feedback Queue"
    ],
    ans:1
  },
  {
    q:"In virtual memory, Belady's Anomaly (where allocating MORE page frames increases the number of page faults) can occur under which replacement policy?",
    opts:[
      "LRU (Least Recently Used)",
      "Optimal (MIN)",
      "FIFO (First-In First-Out)",
      "LFU with stack property"
    ],
    ans:2
  },
  {
    q:"Why does TCP use congestion-control mechanisms such as slow start and congestion avoidance, whereas UDP does not?",
    opts:[
      "UDP operates at the physical layer.",
      "TCP provides reliable, connection-oriented byte-stream delivery and adapts its sending window to avoid overloading network links.",
      "UDP packets have larger headers than TCP segments.",
      "TCP cannot run over IPv4."
    ],
    ans:1
  },
  {
    q:"What is the time complexity of finding both the lower bound and upper bound (count of occurrences of target x) in a sorted array of N integers?",
    opts:["O(N)","O(log N)","O(N log N)","O(1)"],
    ans:1
  }
];
module.exports = { QS, EXTRA10, JAN2027_QS };
