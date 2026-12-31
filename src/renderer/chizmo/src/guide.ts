/** ai-guide.txt: everything an AI tool needs to write a diagram for Chizmo. */
import { ARCHITECTURE, CATEGORIES, categoryOf } from './categories'
import { firstType } from './sheets'

export const EXAMPLE = `title: Online shop
direction: down

user: Customer
web: Shop website [React]
mobile: Shop app [Flutter]
network: Private network {
  gateway: API gateway
  service: Orders service [Java]
  service: Catalogue service [Go]
  database: Orders DB [PostgreSQL]
  cache: Product cache [Redis]
  queue: Order events [Kafka]
  service: Email worker
}
payment: Payment provider
email: Email service

Customer -> Shop website
Customer -> Shop app
Shop website -> API gateway: HTTPS
Shop app -> API gateway: HTTPS
API gateway -> Orders service: REST
API gateway -> Catalogue service: REST
Catalogue service <-> Product cache
Orders service -> Orders DB: reads and writes
Orders service -> Payment provider: takes payment
Orders service --> Order events: order placed
Order events --> Email worker
Email worker -> Email service: sends receipt
`

/** A short piece of the format, shown on the home page beside what it draws. */
export const AI_SAMPLE = `user: Customer
web: Shop
secureapi: Orders API [OAuth 2.0]
database: Orders DB

Customer -> Shop
Shop -> Orders API: place order
Orders API -> Orders DB: saves`

const SAMPLES: Record<string, string> = {
  flowchart: `title: Password reset
view: flowchart
terminal: Start
data: Email entered
decision: Account found?
process: Send reset link
terminal: Done
Start -> Email entered
Email entered -> Account found?
Account found? -> Send reset link: Yes
Account found? -> Done: No
Send reset link -> Done`,
  datamodel: `title: Shop data
view: datamodel
table: Customers {
  id uuid pk
  email text
}
table: Orders {
  id uuid pk
  customer_id uuid fk
  total numeric
}
Customers -- Orders: one to zero or many`,
  sequence: `title: Sign in
view: sequence
actor: Person
web: App
participant: Auth API
database: Users DB
Person -> App: enters email and password
App -> Auth API: POST /login
Auth API -> Users DB: find user
Users DB --> Auth API: user
Auth API -> Auth API: check password
alt password is right
  Auth API --> App: token
  App --> Person: signed in
else wrong password
  Auth API --> App: 401
  App --> Person: try again
end`,
  usecase: `title: Shop use cases
view: usecase
actor: Customer
actor: Support agent
external: Payment provider
group: Shop {
  usecase: Place an order
  usecase: Pay by card
  usecase: Track an order
  usecase: Refund an order
}
Customer -- Place an order
Customer -- Track an order
Place an order --> Pay by card: include
Pay by card -- Payment provider
Support agent -- Refund an order`,
  network: `title: Small office
view: network
internet: Internet
firewall: Firewall
switch: Office switch
accesspoint: Wi-Fi
server: File server
computer: Desk PCs *12
Internet -- Firewall
Firewall -- Office switch
Office switch -- Wi-Fi
Office switch -- File server
Office switch -- Desk PCs`,
}

const NOTES: Record<string, string> = {
  sequence: 'Write the messages in the order they happen; they are drawn top to bottom. Use -> for a call, --> for a reply or an asynchronous message, and A -> A for a call to itself. Write the reply to each call as --> back to the caller: the bars that show who is busy are drawn from the calls and their replies. To put messages in a frame, write a line with the kind and its condition, then the messages, then a line with end. The kinds are alt (if / else), opt (only if), loop (repeat), par (at the same time), break (stop here if) and critical (all or nothing); for example: loop for each item. Inside alt, a line such as else card declined starts the other branch; inside par, else starts the next branch. Frames can sit inside each other. For a note about a message, put a line note: text right under it. To stand for another scenario instead of drawing its steps again, write ref over A, B: Log in, naming the participants it covers and the scenario. A line autonumber after the title numbers the messages. Draw one flow per diagram; for a second flow, start another view: sequence.',
  datamodel: 'List columns inside the table, one per line: name, type, then pk or fk. For a key made of several columns, put pk on each of them. Say how many on each end of a line in words after the colon, as "<this end> to <that end>", where each end is one, many, zero or one, or zero or many; for example one to many, one to zero or many, many to one. Anything after a comma is a label: one to many, places.',
  usecase: 'Put the use cases inside a group for the system, and the actors and outside systems outside it. Join each actor to the use cases they take part in with --. For a use case that always runs another, write A --> B: include; for one that sometimes adds to another, write A --> B: extend. Name only the two to five key use cases, with the same names as the sequence diagrams that follow them.',
  flowchart: 'Arrows go from step to step. Label the arrows that leave a decision, such as Yes and No.',
  network: 'Use -- for a cable and --> for a wireless or VPN link. Label links with their speed or VLAN when known.',
}

/** Each other kind of diagram: its boxes, how its lines read, and a small example. */
function others(): string {
  return CATEGORIES.filter(c => c.id !== ARCHITECTURE).map(c => {
    const kinds = c.kinds.map(k => `      ${k.kind.padEnd(12)} ${k.hint}${k.group ? ' (a group)' : ''}`).join('\n')
    const sample = (SAMPLES[c.id] ?? '').split('\n').map(l => `      ${l}`).join('\n')
    return `  view: ${firstType(c.id)}   ${c.name}: ${c.about}\n${kinds}\n    ${NOTES[c.id] ?? ''}\n    For example:\n${sample}\n`
  }).join('\n')
}

/** Always the architecture guide, with the other kinds of diagram after it. */
export function instructions(_categoryId = ARCHITECTURE): string {
  const category = categoryOf(ARCHITECTURE)
  const sections = [...new Set(category.kinds.map(k => k.section))]
  const list = (group: boolean) => sections.flatMap(section => {
    const kinds = category.kinds.filter(k => k.section === section && !!k.group === group)
    return kinds.length ? [`  ${section}`, ...kinds.map(k => `    ${k.kind.padEnd(10)} ${k.hint}`)] : []
  })
  return `CHIZMO DIAGRAM GUIDE
Chizmo draws ${category.name.toLowerCase()} diagrams from text, in the browser.
You are writing a diagram for it. Reply with the diagram only, inside one code block, in exactly the format below.
Chizmo places the boxes itself, so never write positions, sizes or colours.

IF YOU CAN CREATE FILES (Claude Code, Codex and other coding agents)
  Write the diagram to a file named architecture.chizmo.txt, unless asked for another name. Put only the
  diagram lines in it, with no code block marks. Then tell the person to open the file in Chizmo.
  When the diagram is of a code base, read it first: the readme, the build and deployment files, the entry
  points and the settings that name databases, queues and outside services. Draw what is there, not what
  such a project usually has, and say what you were unsure of.

VIEWS (the 4+1 view model)
  Write one diagram, unless you are asked for views. A project with views follows the 4+1 view model of
  Philippe Kruchten: a logical, a process, a development and a physical view, tied together by a few
  scenarios (the +1). Each view can hold several diagrams. Put each diagram after a line "view: type name",
  where the name is optional. The title goes once, above them. Use the same name for the same thing in
  every diagram.
    Logical view      view: logical       the main parts and what each is responsible for
                      view: datamodel     the tables it stores
    Process view      view: execution     what runs at the same time: processes, threads, goroutines, queues, calls (--> for async)
    Development view  view: development   repositories, modules, builds and releases
    Physical view     view: deployment    where it runs: regions, networks, servers, containers and how many (*3)
                      view: network       how the network is wired
    Scenarios (+1)    view: usecase       who uses the system and its key use cases
                      view: sequence      one key use case from start to end; draw two or three
    Overview          view: context       optional: the system as one box, with the people and outside systems around it
  Architecture diagrams belong to the view their type names. A data model, flowchart, network, use case or sequence
  diagram can go in another view: put a line such as "part of: process" right under its view line.
  Without it, a data model is in the logical view, a flowchart in the process view, a network diagram in
  the physical view, and a use case or sequence diagram in the scenarios. In the scenarios, use the same names
  as the other views, so the scenarios show the design works.
  Draw threads, goroutines, servers and copy counts only when you found them. Never guess how many servers.

OTHER KINDS OF DIAGRAM
  Draw an architecture diagram unless you are asked for another kind. For another kind, put a line naming it
  after the title, such as "view: flowchart", and use only the kinds of box listed for it below.
${others()}
LINES
  title: name of the diagram
  direction: down         (or right; down suits most screens)
  kind: Name              a box
  kind: Name [technology] a box with a short note under the name
  kind: Name [technology] *3   three copies of it run (scaling); not for groups
  kind: Name {            a group; put boxes on the next lines and close it with }
  }
  # a comment

ARROWS
  A -> B: label           a call or a flow of data
  A --> B: label          dashed: asynchronous, events, replies
  A <-> B                 both ways
  A -- B                  a line with no arrowhead
The label is optional. Use the name of the box exactly as you declared it. Groups can be inside groups,
and arrows can join a group as well as a box.

NAMES
  Put a name in "double quotes" if it contains : [ ] { } or an arrow.
  Arrow labels and the text of a note follow the same rule. Only boxes show a [technology] note, not groups.
  For an optional path, say so in the label: A -> B: only when enabled
  Give every box its own name. If two must share one, add an alias: service: Cache as cache2

KINDS OF BOX
${list(false).join('\n')}

KINDS OF GROUP
${list(true).join('\n')}

MAKING IT EASY TO READ
  Show one level of detail. 6 to 20 boxes is best; split a bigger system into several diagrams.
  Declare the boxes in the order a request travels, starting with the person who uses the system.
  Label an arrow with what travels or why, in a few words.
  Use groups for real boundaries: a network, a region, a cluster, an environment, a team's system.
  Choose the most exact kind there is, and use box only when nothing fits.
  For Kafka use topic boxes, and for RabbitMQ an exchange and queues, inside a broker group.
  Draw messages as: producer -> topic or exchange, then queue or topic -> consumer, with dashed arrows.
  Mark how an API is protected only when you have seen it. Use secureapi when the sign-in check exists, and
  name it: secureapi: Orders API [OAuth 2.0]. Use unsecuredapi only when you have confirmed there is no check.
  When you are not sure, use api. A wrong "secured" is worse than no mark.
  For an AI agent, put its parts inside an agentsystem group: the agent, its llm, thinking, memory, prompt,
  knowledge, tool or mcp, guardrail and human approval. Draw only the parts that exist.
  To show the order of a flow, start the labels with 1, 2, 3. Chizmo can present the diagram step by step,
  and it follows these numbers.
  When you are drawing an existing code base, draw only what you found in it.

EXAMPLE
\`\`\`
${EXAMPLE}\`\`\`
`
}

/** What to tell a coding agent, run inside a project. */
export const agentRequest = (guideUrl: string, categoryId = ARCHITECTURE) => {
  if (categoryId === ARCHITECTURE) return `Read ${guideUrl} and draw the architecture of this project as a Chizmo diagram. Save it as architecture.chizmo.txt.`
  const type = firstType(categoryId)
  const what = categoryId === 'datamodel' ? 'the data this project stores' : categoryId === 'sequence' ? 'the main request path through this project' : categoryId === 'network' ? 'the network this project runs on' : 'the main process in this project'
  return `Read ${guideUrl} and draw ${what} as a Chizmo ${categoryOf(categoryId).name.toLowerCase()} diagram (start it with "view: ${type}"). Save it as ${type}.chizmo.txt.`
}

/** A line for the AI prompt that names the kind of diagram the current tab holds. */
export const kindLine = (categoryId: string) => categoryId === ARCHITECTURE ? '' : `\nKIND OF DIAGRAM\nDraw a ${categoryOf(categoryId).name.toLowerCase()} diagram: put "view: ${firstType(categoryId)}" after the title and use only its kinds of box.\n`

export const viewsRequest = (guideUrl: string) => `Read ${guideUrl} and draw the architecture of this project in the 4+1 views: a logical view (add a data model if it stores data), a process view (view: execution), a development view, a physical view (view: deployment), and for the scenarios a use case diagram of its two or three key use cases with a sequence diagram for each, named the same and using the names from the other views. Skip a view you found nothing for. Save it as architecture.chizmo.txt.`
