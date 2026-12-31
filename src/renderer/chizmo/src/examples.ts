/** Ready diagrams to start from, written in the same text format people use. */
import positioned from './examples.layout.json'
import { fromFile } from './files'
import { EXAMPLE } from './guide'

export const EXAMPLES: { name: string; about: string; text: string }[] = [
  { name: 'Online shop', about: 'Web and mobile apps, services, data and events', text: EXAMPLE },
  {
    name: 'Microservices on Kubernetes', about: 'Load balancer, cluster, message queue and monitoring',
    text: `title: Microservices on Kubernetes
direction: down

user: Visitor
cdn: CDN
region: Cloud region {
  balancer: Load balancer
  cluster: Kubernetes cluster {
    gateway: Ingress
    service: Accounts
    service: Bookings
    service: Notifications
    queue: Event bus
  }
  database: Accounts DB
  database: Bookings DB
  monitor: Logs and metrics
}

Visitor -> CDN
CDN -> Load balancer
Load balancer -> Ingress
Ingress -> Accounts
Ingress -> Bookings
Accounts -> Accounts DB
Bookings -> Bookings DB
Bookings --> Event bus: booking made
Event bus --> Notifications
Kubernetes cluster --> Logs and metrics
`,
  },
  {
    name: 'AI assistant with your documents', about: 'Retrieval, an agent, tools and a model',
    text: `title: AI assistant with your documents
direction: right

user: Employee
web: Chat page
auth: Single sign-on
service: Assistant API
agent: Assistant agent
model: Language model
vector: Document index
storage: Company documents
function: Indexer
external: Ticket system

Employee -> Chat page
Chat page -> Single sign-on: signs in
Chat page -> Assistant API: question
Assistant API -> Assistant agent
Assistant agent <-> Language model: prompt and reply
Assistant agent -> Document index: finds passages
Assistant agent -> Ticket system: tool call
Company documents --> Indexer: new file
Indexer --> Document index
`,
  },
  {
    name: 'Secure delivery to production', about: 'From a commit to a running service, with the safety around it',
    text: `title: Secure delivery to production
direction: down

user: Developer
repo: Code repository
ci: Build and test
registry: Image registry
account: Cloud account {
  environment: Production {
    dns: Domain
    firewall: Web firewall
    balancer: Load balancer
    container: App containers
    secrets: Secret store
    database: Database
  }
}
monitor: Alerts

Developer -> Code repository: 1 push
Code repository -> Build and test: 2 start
Build and test -> Image registry: 3 image
Image registry --> App containers: 4 deploy
Domain -> Web firewall
Web firewall -> Load balancer
Load balancer -> App containers
App containers -> Secret store: reads keys
App containers -> Database
App containers --> Alerts
`,
  },
  {
    name: 'Data platform', about: 'Devices and databases into a warehouse and reports',
    text: `title: Data platform
direction: down

device: Sensors
database: App database
queue: Event stream
pipeline: Nightly pipeline
pipeline: Stream processor
warehouse: Data warehouse
analytics: Dashboards
user: Analyst

Sensors --> Event stream
Event stream --> Stream processor
Stream processor -> Data warehouse
App database --> Nightly pipeline
Nightly pipeline -> Data warehouse
Dashboards -> Data warehouse: queries
Analyst -> Dashboards
`,
  },
  {
    name: 'Messaging with Kafka and RabbitMQ', about: 'Producers, topics, an exchange, queues and scaled consumers',
    text: `title: Messaging with Kafka and RabbitMQ
direction: down

producer: Order API [Java] *2
broker: Kafka {
  topic: order-events [6 partitions]
}
consumer: Billing [consumer group] *3
broker: RabbitMQ {
  exchange: notifications [fanout]
  queue: email
  queue: sms
}
consumer: Email sender
consumer: SMS sender
vm: Reporting server

Order API --> order-events: publishes
order-events --> Billing
order-events --> Reporting server
Billing --> notifications: invoice ready
notifications --> email
notifications --> sms
email --> Email sender
sms --> SMS sender
`,
  },
  {
    name: 'Inside an AI agent', about: 'Secured API, thinking, LLM, memory, tools, guardrail and approval',
    text: `title: Inside an AI agent
direction: down

user: Customer
web: Support chat
secureapi: Agent API [OAuth 2.0]
agentsystem: Support agent {
  guardrail: Input and output checks
  agent: Agent
  thinking: Plan next step
  llm: Language model
  memory: Conversation memory
  knowledge: Help articles
  mcp: Order tools
  human: Refund approval
}
database: Orders DB

Customer -> Support chat
Support chat -> Agent API: question
Agent API -> Input and output checks
Input and output checks -> Agent
Agent -> Plan next step
Plan next step <-> Language model
Agent <-> Conversation memory
Agent -> Help articles: searches
Agent -> Order tools: looks up order
Agent -> Refund approval: refund
Order tools -> Orders DB
`,
  },
  {
    name: 'One system in 4+1 views', about: 'An order service in all five views, with a data model, its key use cases and a scenario',
    text: `title: One system in 4+1 views

view: logical
direction: right
user: Customer
web: Shop
service: Orders
service: Payments
database: Orders DB
Customer -> Shop
Shop -> Orders: HTTPS
Orders -> Payments: gRPC
Orders -> Orders DB

view: datamodel Order data
table: Customers {
  id uuid pk
  email text
}
table: Orders {
  id uuid pk
  customer_id uuid fk
  status text
  total numeric
}
table: Order lines {
  order_id uuid pk fk
  product text pk
  quantity int
}
table: Payments {
  id uuid pk
  order_id uuid fk
  amount numeric
}
Customers -- Orders: one to zero or many
Orders -- Order lines: one to many
Orders -- Payments: one to zero or many

view: execution
direction: down
web: Shop
threadpool: Request handlers
asynctask: Send receipt
queue: Order events
goroutine: Payment worker
database: Orders DB
Shop -> Request handlers: HTTPS
Request handlers -> Orders DB: writes
Request handlers --> Order events: order placed
Order events --> Payment worker
Payment worker --> Send receipt

view: development
direction: right
repo: Shop repo [TypeScript]
repo: Orders repo [Go]
repo: Payments repo [Go]
ci: Build and test [GitHub Actions]
registry: Container images
Shop repo -> Build and test
Orders repo -> Build and test
Payments repo -> Build and test
Build and test -> Container images: push

view: deployment
direction: down
user: Customer
region: Cloud region {
  balancer: Load balancer
  autoscale: App servers {
    vm: Orders [Go] *3
    vm: Payments [Go] *2
  }
  database: Orders DB [PostgreSQL] *2
}
Customer -> Load balancer: HTTPS
Load balancer -> Orders
Orders -> Payments
Orders -> Orders DB

view: usecase Key use cases
actor: Customer
external: Card network
group: Shop {
  usecase: Place an order
  usecase: Track an order
}
Customer -- Place an order
Customer -- Track an order
Place an order -- Card network

view: sequence Place an order
actor: Customer
web: Shop
participant: Orders
participant: Payments
database: Orders DB
Customer -> Shop: place order
Shop -> Orders: POST /orders
Orders -> Orders DB: save order
Orders -> Payments: charge
note: times out after 10 seconds, which counts as declined
alt approved
  Payments --> Orders: paid
  Orders --> Shop: 201 Created
  Shop --> Customer: order confirmed
else declined
  Payments --> Orders: declined
  Orders --> Shop: 402 Payment required
  Shop --> Customer: try another card
end
`,
  },
  {
    name: 'Password reset flowchart', about: 'Steps, a decision, data in and out, and where it ends',
    text: `title: Password reset flowchart
view: flowchart
terminal: Start
data: Person enters their email
decision: Account found?
process: Make a one-time link [valid for 30 minutes]
store: Reset tokens
document: Reset email
decision: Link used in time?
process: Choose a new password
terminal: Done
Start -> Person enters their email
Person enters their email -> Account found?
Account found? -> Make a one-time link: Yes
Account found? -> Done: No, same message for safety
Make a one-time link -> Reset tokens
Make a one-time link -> Reset email
Reset email -> Link used in time?
Link used in time? -> Choose a new password: Yes
Link used in time? -> Person enters their email: No
Choose a new password -> Done
`,
  },
  {
    name: 'Office network', about: 'Internet, firewall, DMZ, switches, Wi-Fi and devices',
    text: `title: Office network
view: network
internet: Internet
router: Edge router
firewall: Firewall
dmz: DMZ {
  server: Web server
}
subnet: Office LAN 10.0.1.0/24 {
  switch: Core switch
  accesspoint: Wi-Fi [WPA3]
  computer: Desk PCs *12
  printer: Printer
  storage: File storage [NAS]
}
laptop: Remote staff
Internet -- Edge router
Edge router -- Firewall
Firewall -- Web server
Firewall -- Core switch: 1 Gbps
Core switch -- Wi-Fi
Core switch -- Desk PCs
Core switch -- Printer
Core switch -- File storage
Remote staff --> Firewall: VPN
`,
  },
  {
    name: 'Shop data model', about: 'Tables, keys and how they relate, with crow\'s foot lines',
    text: `title: Shop data model
view: datamodel
direction: right
table: Customers {
  id uuid pk
  email text unique
  name text
  created_at timestamptz
}
table: Orders {
  id uuid pk
  customer_id uuid fk
  status order_status
  total numeric(10,2)
  placed_at timestamptz
}
table: Order lines {
  order_id uuid pk fk
  product_id uuid pk fk
  quantity int
  price numeric(10,2)
}
table: Products {
  id uuid pk
  name text
  price numeric(10,2)
}
enum: order_status {
  placed
  paid
  shipped
  cancelled
}
Customers -- Orders: one to zero or many
Orders -- Order lines: one to many
Products -- Order lines: one to zero or many
Orders --> order_status
`,
  },
  {
    name: 'Checkout sequence', about: 'Messages in time order: calls, replies, a retry loop and if / else',
    text: `title: Checkout sequence
view: sequence
actor: Customer
web: Shop app
participant: Orders API
external: Payment provider
database: Orders DB
queue: Order events
Customer -> Shop app: Pay now
Shop app -> Orders API: POST /orders
Orders API -> Orders DB: save order (pending)
loop up to 3 tries
  Orders API -> Payment provider: charge card
end
alt approved
  Payment provider --> Orders API: approved
  Orders API -> Orders API: mark as paid
  Orders API -> Orders DB: update order
  Orders API --> Order events: order paid
  Orders API --> Shop app: 201 Created
  Shop app --> Customer: Thank you
else declined
  Payment provider --> Orders API: declined
  Orders API --> Shop app: 402 Payment required
  Shop app --> Customer: Try another card
end
`,
  },
  {
    name: 'Three-tier web app', about: 'The classic: browser, server and database',
    text: `title: Three-tier web app
direction: right

user: User
web: Browser
service: Web server
database: Database
storage: Uploads

User -> Browser
Browser <-> Web server: HTTPS
Web server -> Database: SQL
Web server -> Uploads: files
`,
  },
]

/** An example already laid out, so that it opens and shows at once. Made by scripts/layout-examples.mjs. */
export const exampleDoc = (name: string) => fromFile(JSON.stringify((positioned as Record<string, unknown>)[name]))
