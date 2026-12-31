/**
 * Diagram categories. The palette, the text format and ai-guide.txt all read from here,
 * so a new category is a new entry in CATEGORIES and nothing else.
 */
import type { IconName } from './icons'

/** Flowchart outlines. Kinds without one are drawn as a card with an icon. */
export type Shape = 'pill' | 'rect' | 'diamond' | 'slant' | 'doc' | 'sub' | 'cylinder' | 'circle' | 'oval' | 'hexagon' | 'manual' | 'offpage' | 'delay' | 'docs'

export interface Kind {
  /** The word used in the text format. */
  kind: string
  name: string
  icon: IconName
  color: string
  section: string
  /** Other words people and AI tools use for the same thing. */
  aliases: string[]
  group?: boolean
  hint: string
  shape?: Shape
  /** A table with columns, in a data model. */
  table?: boolean
}

export interface Category {
  id: string
  name: string
  kinds: Kind[]
  /** The kind used for a word nobody knows. */
  fallback: string
  /** The kind offered first when a new box is added from another one. */
  usual: string
  /** Offered first when adding a box from another one. */
  quick: string[]
  /** Labels that one click puts on an arrow. */
  chips: string[]
  /** What a solid and a dashed line mean. */
  lines: { name: string; solid: string; dashed: string }
  /** How a new arrow starts. */
  arrows: 'forward' | 'none'
  direction: 'right' | 'down'
  /** Short words that tell this kind of diagram apart, for the AI guide. */
  about: string
  /** Lines say how many on each end (crow's foot). */
  cardinality?: boolean
}

const k = (section: string, color: string, kind: string, name: string, icon: IconName, aliases: string[], hint: string, group = false): Kind =>
  ({ section, color, kind, name, icon, aliases, hint, group })

const softwareArchitecture: Category = {
  id: 'software-architecture',
  name: 'Software architecture',
  fallback: 'box',
  usual: 'service',
  quick: ['service', 'database', 'web', 'api', 'queue', 'cache', 'user', 'external'],
  chips: ['HTTPS', 'gRPC', 'WebSocket', 'SOAP', 'Event', 'Push'],
  lines: { name: 'Call', solid: 'Solid (sync)', dashed: 'Dashed (async)' },
  arrows: 'forward',
  direction: 'right',
  about: 'services, data stores, queues and how they call each other',
  kinds: [
    k('People and apps', '#7c3aed', 'user', 'User', 'user', ['person', 'actor', 'customer', 'client'], 'a person who uses the system'),
    k('People and apps', '#7c3aed', 'team', 'Team', 'users', ['users', 'people', 'staff'], 'a group of people'),
    k('People and apps', '#2563eb', 'web', 'Web app', 'web', ['webapp', 'website', 'browser', 'frontend', 'ui'], 'a web page or web app'),
    k('People and apps', '#2563eb', 'mobile', 'Mobile app', 'mobile', ['app', 'ios', 'android'], 'a phone or tablet app'),
    k('People and apps', '#2563eb', 'desktop', 'Desktop app', 'desktop', ['desktopapp'], 'an installed desktop app'),
    k('People and apps', '#2563eb', 'cli', 'Command line', 'cli', ['terminal', 'script'], 'a command line tool or script'),
    k('People and apps', '#2563eb', 'device', 'Device', 'device', ['iot', 'sensor', 'hardware', 'kiosk'], 'a device, sensor or machine'),

    k('Compute', '#0d9488', 'service', 'Service', 'service', ['server', 'microservice', 'backend', 'worker', 'component'], 'a backend service or worker'),
    k('Compute', '#0d9488', 'api', 'API', 'api', ['endpoint', 'rest', 'graphql', 'grpc'], 'an API'),
    k('Compute', '#16a34a', 'secureapi', 'Secured API', 'secureapi', ['securedapi', 'protectedapi'], 'an API that checks who is calling'),
    k('Compute', '#dc2626', 'unsecuredapi', 'Unsecured API', 'unsecuredapi', ['unsecureapi', 'insecureapi', 'anonymousapi'], 'an API anyone can call, with no sign-in'),
    k('Compute', '#0d9488', 'gateway', 'Gateway', 'gateway', ['apigateway', 'ingress', 'proxy'], 'an API gateway or proxy'),
    k('Compute', '#0d9488', 'balancer', 'Load balancer', 'balancer', ['loadbalancer', 'lb'], 'a load balancer'),
    k('Compute', '#0d9488', 'function', 'Function', 'function', ['lambda', 'serverless'], 'a serverless function'),
    k('Compute', '#0d9488', 'scheduler', 'Scheduler', 'scheduler', ['cron', 'job', 'timer'], 'a scheduled job'),
    k('Compute', '#0d9488', 'container', 'Container', 'container', ['docker', 'pod'], 'a container or pod'),
    k('Compute', '#0d9488', 'vm', 'Virtual machine', 'vm', ['virtualmachine', 'ec2', 'instance', 'host'], 'a virtual machine'),
    k('Compute', '#0d9488', 'workflow', 'Workflow', 'workflow', ['orchestrator', 'saga', 'temporal', 'stepfunctions'], 'a workflow or orchestrator'),
    k('Compute', '#0d9488', 'realtime', 'Real-time server', 'realtime', ['websocket', 'socket', 'sse', 'signaling'], 'live connections such as WebSockets'),
    k('Concurrency', '#0f766e', 'goroutine', 'Goroutine', 'goroutine', ['goroutines'], 'a Go routine'),
    k('Concurrency', '#0f766e', 'virtualthread', 'Virtual thread', 'virtualthread', ['virtualthreads', 'greenthread', 'fiber'], 'a Java virtual thread or similar light thread'),
    k('Concurrency', '#0f766e', 'threadpool', 'Thread pool', 'threadpool', ['threads', 'thread', 'workerpool', 'executor'], 'a pool of threads or workers'),
    k('Concurrency', '#0f766e', 'asynctask', 'Async task', 'asynctask', ['async', 'coroutine', 'future', 'promise', 'asynccall'], 'work that runs without the caller waiting'),
    k('Concurrency', '#0f766e', 'gochannel', 'Go channel', 'gochannel', ['chan', 'blockingqueue'], 'a channel passing values between goroutines or threads'),
    k('Concurrency', '#0f766e', 'lock', 'Lock', 'lock', ['mutex', 'semaphore', 'synchronized'], 'a mutex or semaphore that makes callers take turns'),

    k('Data', '#d97706', 'database', 'Database', 'database', ['db', 'datastore', 'sql', 'nosql'], 'a database'),
    k('Data', '#d97706', 'cache', 'Cache', 'cache', ['redis', 'memcache'], 'a cache'),
    k('Messaging', '#db2777', 'queue', 'Queue', 'queue', ['rabbitmq', 'sqs', 'mq', 'jobqueue'], 'a queue of work, such as RabbitMQ or SQS'),
    k('Messaging', '#db2777', 'topic', 'Topic or stream', 'topic', ['kafka', 'stream', 'kinesis', 'pubsub', 'bus', 'eventbus'], 'a topic or event stream, such as Kafka'),
    k('Messaging', '#db2777', 'exchange', 'Exchange', 'exchange', ['router', 'fanout'], 'a RabbitMQ exchange or message router'),
    k('Messaging', '#0d9488', 'producer', 'Producer', 'producer', ['publisher', 'sender'], 'a program that sends messages'),
    k('Messaging', '#0d9488', 'consumer', 'Consumer', 'consumer', ['subscriber', 'listener', 'consumergroup'], 'a program that reads messages'),
    k('Messaging', '#db2777', 'push', 'Push notification', 'push', ['pushnotification', 'fcm', 'apns'], 'notifications pushed to phones or browsers, such as FCM or APNs'),
    k('Data', '#d97706', 'storage', 'File storage', 'storage', ['bucket', 'blob', 'files', 'objectstore'], 'files or object storage'),
    k('Data', '#d97706', 'search', 'Search index', 'search', ['searchindex', 'index'], 'a search index'),
    k('Data', '#d97706', 'vector', 'Vector database', 'vector', ['vectordb', 'vectorstore', 'embeddings'], 'a vector database for embeddings'),
    k('Data', '#db2777', 'pipeline', 'Data pipeline', 'pipeline', ['etl', 'elt', 'ingest', 'ingestion', 'batch'], 'a job that moves or reshapes data'),
    k('Data', '#d97706', 'warehouse', 'Data warehouse', 'warehouse', ['datawarehouse', 'datalake', 'lake', 'lakehouse'], 'a data warehouse or lake'),
    k('Data', '#d97706', 'analytics', 'Reports', 'analytics', ['bi', 'dashboard', 'reporting'], 'reports and dashboards'),

    k('AI agents', '#9333ea', 'agent', 'AI agent', 'agent', ['bot', 'assistant', 'aiagent'], 'an AI agent: a program that decides what to do next'),
    k('AI agents', '#9333ea', 'supervisor', 'Orchestrator agent', 'supervisor', ['coordinator', 'leadagent', 'supervisoragent'], 'an agent that directs other agents'),
    k('AI agents', '#9333ea', 'llm', 'LLM', 'llm', ['languagemodel', 'foundationmodel'], 'a large language model'),
    k('AI agents', '#9333ea', 'model', 'AI model', 'ai', ['ai', 'ml'], 'another AI model, such as speech or vision'),
    k('AI agents', '#9333ea', 'thinking', 'Thinking', 'thinking', ['reasoning', 'planner', 'planning'], 'the reasoning or planning step of an agent'),
    k('AI agents', '#9333ea', 'memory', 'Memory', 'memory', ['agentmemory'], 'what an agent remembers'),
    k('AI agents', '#9333ea', 'prompt', 'Prompt', 'prompt', ['systemprompt', 'instructions'], 'instructions given to a model'),
    k('AI agents', '#9333ea', 'knowledge', 'Knowledge base', 'knowledge', ['knowledgebase', 'rag', 'retriever'], 'documents an agent searches (RAG)'),
    k('AI agents', '#9333ea', 'tool', 'Agent tool', 'tool', ['plugin', 'skill'], 'a tool an agent calls'),
    k('AI agents', '#9333ea', 'mcp', 'MCP server', 'mcp', ['mcpserver'], 'an MCP server that offers tools'),
    k('AI agents', '#dc2626', 'guardrail', 'Guardrail', 'guard', ['policy', 'filter', 'moderation'], 'automatic checks on what goes in and out'),
    k('AI agents', '#2563eb', 'human', 'Human approval', 'human', ['approval', 'humanapproval', 'humanintheloop'], 'a person who approves before something happens'),
    k('AI agents', '#9333ea', 'evaluation', 'Evaluation', 'evaluation', ['evals', 'eval', 'judge'], 'tests that score what an agent did'),
    k('Platform', '#475569', 'external', 'External system', 'external', ['thirdparty', 'saas', 'vendor', 'cloud'], 'a system you do not own'),
    k('Platform', '#475569', 'cdn', 'CDN', 'cdn', ['edge'], 'a CDN or edge'),
    k('Security and network', '#dc2626', 'auth', 'Sign-in', 'auth', ['identity', 'security', 'idp', 'sso', 'oauth'], 'sign-in and identity'),
    k('Security and network', '#dc2626', 'firewall', 'Firewall', 'firewall', ['waf'], 'a firewall or web application firewall'),
    k('Security and network', '#dc2626', 'secrets', 'Secrets', 'vault', ['vault', 'kms', 'keys', 'secretsmanager'], 'secrets and encryption keys'),
    k('Security and network', '#475569', 'dns', 'DNS', 'dns', ['domain'], 'domain names'),
    k('Delivery', '#0891b2', 'repo', 'Code repository', 'repository', ['repository', 'git', 'github', 'gitlab'], 'where the code is kept'),
    k('Delivery', '#0891b2', 'ci', 'Build and deploy', 'ci', ['cicd', 'build', 'deploy', 'jenkins', 'githubactions'], 'a build or deployment pipeline'),
    k('Delivery', '#0891b2', 'registry', 'Registry', 'registry', ['imageregistry', 'artifacts', 'packages'], 'images and build outputs'),
    k('Delivery', '#475569', 'config', 'Configuration', 'config', ['settings', 'featureflags', 'flags'], 'settings and feature flags'),
    k('Platform', '#475569', 'monitor', 'Monitoring', 'monitor', ['monitoring', 'logging', 'logs', 'metrics'], 'logs, metrics and alerts'),
    k('Platform', '#475569', 'email', 'Email or messages', 'mail', ['mail', 'sms', 'notification'], 'email, SMS or notifications'),
    k('Platform', '#475569', 'payment', 'Payments', 'payment', ['billing', 'psp'], 'a payment system'),
    k('Platform', '#64748b', 'box', 'Box', 'box', ['generic', 'thing'], 'anything else'),
    k('Platform', '#ca8a04', 'note', 'Note', 'note', ['comment', 'text'], 'a note on the drawing'),

    k('Groups', '#64748b', 'group', 'Group', 'group', ['boundary', 'system', 'layer'], 'any boundary', true),
    k('Groups', '#2563eb', 'region', 'Region', 'region', ['datacenter', 'datacentre', 'location'], 'a cloud region or data centre', true),
    k('Groups', '#0d9488', 'network', 'Network', 'network', ['vpc', 'subnet', 'vnet'], 'a network or subnet', true),
    k('Groups', '#9333ea', 'cluster', 'Cluster', 'cluster', ['kubernetes', 'k8s', 'namespace', 'pool'], 'a cluster of machines', true),
    k('Groups', '#db2777', 'broker', 'Message broker', 'broker', ['messagebroker', 'kafkacluster'], 'a Kafka or RabbitMQ broker holding topics or queues', true),
    k('Groups', '#0891b2', 'autoscale', 'Autoscaling group', 'autoscale', ['autoscaling', 'asg', 'scaleset', 'replicaset'], 'machines or containers that scale together', true),
    k('Groups', '#0891b2', 'zone', 'Availability zone', 'zone', ['az', 'availabilityzone'], 'an availability zone', true),
    k('Groups', '#16a34a', 'environment', 'Environment', 'environment', ['env', 'stage'], 'production, staging and so on', true),
    k('Groups', '#d97706', 'account', 'Account', 'account', ['subscription', 'tenant', 'project', 'organisation', 'organization'], 'a cloud account or tenant', true),
    k('Groups', '#9333ea', 'agentsystem', 'Agent system', 'agentsystem', ['agentteam', 'multiagent', 'crew'], 'one agent and its parts, or a team of agents', true),
  ],
}

const f = (color: string, kind: string, name: string, icon: IconName, aliases: string[], hint: string, shape: Shape): Kind =>
  ({ section: 'Shapes', color, kind, name, icon, aliases, hint, shape })

const flowchart: Category = {
  id: 'flowchart',
  name: 'Flowchart',
  fallback: 'process',
  usual: 'process',
  quick: ['process', 'decision', 'terminal', 'data', 'loop', 'manual', 'delay', 'document', 'subprocess'],
  chips: ['Yes', 'No'],
  lines: { name: 'Line', solid: 'Solid', dashed: 'Dashed' },
  arrows: 'forward',
  direction: 'down',
  about: 'the steps of a process, its decisions, and where it starts and ends',
  kinds: [
    f('#16a34a', 'terminal', 'Start or end', 'fterminal', ['start', 'end', 'begin', 'stop', 'finish', 'terminator'], 'where the process starts or ends', 'pill'),
    f('#4f46e5', 'process', 'Step', 'fprocess', ['step', 'action', 'task', 'activity'], 'something that is done', 'rect'),
    f('#d97706', 'decision', 'Decision', 'fdecision', ['if', 'choice', 'condition', 'question', 'check'], 'a question; label the arrows that leave it, such as Yes and No', 'diamond'),
    f('#0891b2', 'data', 'Input or output', 'fdata', ['input', 'output', 'io', 'inputoutput', 'read', 'write'], 'data that comes in or goes out', 'slant'),
    f('#7c3aed', 'document', 'Document', 'fdoc', ['report', 'paper', 'form', 'letter'], 'a document or report', 'doc'),
    f('#4338ca', 'subprocess', 'Subprocess', 'fsub', ['predefined', 'routine', 'subroutine', 'procedure'], 'a step that is a whole process of its own', 'sub'),
    f('#0d9488', 'loop', 'Loop or preparation', 'fprep', ['repeat', 'foreach', 'prepare', 'preparation', 'setup', 'init', 'hexagon'], 'a loop or a set-up step, such as For each order', 'hexagon'),
    f('#0f766e', 'manual', 'Manual input', 'fmanual', ['manualinput', 'enter', 'type', 'keyboard', 'userinput'], 'something a person types in, such as Enter card details', 'manual'),
    f('#db2777', 'delay', 'Delay', 'fdelay', ['wait', 'pause', 'timer', 'sleep'], 'waiting, such as Wait 24 hours', 'delay'),
    f('#7c3aed', 'documents', 'Documents', 'fdocs', ['docs', 'reports', 'multidocument', 'multipledocuments'], 'several documents, such as Invoices', 'docs'),
    f('#ea580c', 'store', 'Data store', 'database', ['database', 'db', 'storage', 'records', 'file'], 'where data is kept', 'cylinder'),
    f('#64748b', 'connector', 'Connector', 'fconnector', ['jump', 'onpage', 'link'], 'joins two parts of a long chart', 'circle'),
    f('#475569', 'offpage', 'Off-page connector', 'foffpage', ['continue', 'continues', 'page', 'nextpage'], 'the chart continues in another diagram', 'offpage'),
    k('Shapes', '#ca8a04', 'note', 'Note', 'note', ['comment', 'text'], 'a note on the chart'),
    k('Groups', '#64748b', 'group', 'Group', 'group', ['boundary', 'section', 'phase'], 'a part of the process', true),
    k('Groups', '#2563eb', 'lane', 'Swimlane', 'lane', ['swimlane', 'pool', 'role', 'department', 'team'], 'the steps one person or team does', true),
  ],
}

const network: Category = {
  id: 'network',
  name: 'Network',
  fallback: 'device',
  usual: 'switch',
  quick: ['switch', 'router', 'firewall', 'server', 'computer', 'accesspoint', 'internet', 'printer'],
  chips: ['1 Gbps', '10 Gbps', 'Wi-Fi', 'VPN', 'Fibre', 'Trunk'],
  lines: { name: 'Link', solid: 'Wired', dashed: 'Wireless or VPN' },
  arrows: 'none',
  direction: 'down',
  about: 'routers, switches, firewalls, servers and devices, and how they are wired',
  kinds: [
    k('Outside', '#0284c7', 'internet', 'Internet', 'internet', ['web', 'wan', 'isp'], 'the internet or a provider network'),
    k('Outside', '#0284c7', 'modem', 'Modem', 'modem', ['ont', 'dsl', 'cable'], 'the line into the building'),
    k('Routing and security', '#0d9488', 'router', 'Router', 'router', ['gateway', 'edge', 'core'], 'routes traffic between networks'),
    k('Routing and security', '#dc2626', 'firewall', 'Firewall', 'firewall', ['utm', 'ngfw'], 'filters traffic'),
    k('Routing and security', '#dc2626', 'vpn', 'VPN gateway', 'vpn', ['vpngateway', 'tunnel', 'ipsec', 'wireguard'], 'joins sites or remote users securely'),
    k('Routing and security', '#0d9488', 'balancer', 'Load balancer', 'balancer', ['lb', 'loadbalancer', 'haproxy'], 'spreads traffic over servers'),
    k('Switching', '#2563eb', 'switch', 'Switch', 'switch', ['l2switch', 'l3switch', 'coreswitch'], 'connects the devices of one network'),
    k('Switching', '#2563eb', 'accesspoint', 'Wireless access point', 'accesspoint', ['ap', 'wifi', 'wireless', 'wlan'], 'Wi-Fi for nearby devices'),
    k('Devices', '#475569', 'server', 'Server', 'server', ['host', 'machine', 'vm'], 'a physical or virtual server'),
    k('Devices', '#ea580c', 'storage', 'Storage', 'storage', ['nas', 'san', 'fileserver'], 'shared disks: NAS or SAN'),
    k('Devices', '#7c3aed', 'computer', 'Computer', 'desktop', ['pc', 'desktop', 'workstation'], 'a desktop computer'),
    k('Devices', '#7c3aed', 'laptop', 'Laptop', 'laptop', ['notebook'], 'a laptop'),
    k('Devices', '#7c3aed', 'phone', 'Phone', 'mobile', ['mobile', 'smartphone', 'tablet', 'ipphone'], 'a phone or tablet'),
    k('Devices', '#475569', 'printer', 'Printer', 'printer', ['scanner', 'mfp'], 'a printer or scanner'),
    k('Devices', '#475569', 'camera', 'Camera', 'camera', ['cctv', 'ipcamera'], 'a security camera'),
    k('Devices', '#64748b', 'device', 'Device', 'device', ['iot', 'sensor', 'thing'], 'anything else on the network'),
    k('Devices', '#ca8a04', 'note', 'Note', 'note', ['comment', 'text'], 'a note on the drawing'),
    k('Groups', '#64748b', 'group', 'Group', 'group', ['boundary', 'zone'], 'any boundary', true),
    k('Groups', '#2563eb', 'site', 'Site', 'region', ['office', 'branch', 'building', 'datacenter', 'datacentre', 'campus'], 'an office or data centre', true),
    k('Groups', '#0d9488', 'subnet', 'Subnet', 'network', ['lan', 'segment', 'network'], 'one network, such as 10.0.1.0/24', true),
    k('Groups', '#9333ea', 'vlan', 'VLAN', 'lane', ['virtuallan'], 'a VLAN', true),
    k('Groups', '#dc2626', 'dmz', 'DMZ', 'guard', ['perimeter'], 'the part that faces the internet', true),
    k('Groups', '#0284c7', 'cloud', 'Cloud network', 'internet', ['vpc', 'vnet', 'aws', 'azure', 'gcp'], 'a network in a cloud provider', true),
    k('Groups', '#475569', 'rack', 'Rack', 'rack', ['cabinet'], 'a rack of equipment', true),
  ],
}

const t = (color: string, kind: string, name: string, aliases: string[], hint: string): Kind =>
  ({ section: 'Tables', color, kind, name, icon: 'table', aliases, hint, table: true })

const dataModel: Category = {
  id: 'datamodel',
  name: 'Data model',
  fallback: 'table',
  usual: 'table',
  quick: ['table', 'dbview', 'note'],
  chips: [],
  lines: { name: 'Line', solid: 'Solid', dashed: 'Dashed (optional link)' },
  arrows: 'none',
  direction: 'right',
  about: 'tables, their columns and keys, and how they relate (one to many and so on)',
  cardinality: true,
  kinds: [
    t('#2563eb', 'table', 'Table', ['entity', 'collection', 'relation'], 'a table; list its columns inside { }'),
    t('#0891b2', 'dbview', 'View', ['sqlview', 'materializedview'], 'a database view'),
    t('#7c3aed', 'enum', 'Enum', ['enumeration', 'lookup', 'type'], 'a fixed list of values; put one value per line'),
    k('Tables', '#ca8a04', 'note', 'Note', 'note', ['comment', 'text'], 'a note on the drawing'),
    k('Groups', '#64748b', 'group', 'Group', 'group', ['boundary', 'area'], 'any boundary', true),
    k('Groups', '#0d9488', 'schema', 'Schema', 'network', ['database', 'namespace', 'module'], 'a schema or database', true),
  ],
}

const sequence: Category = {
  id: 'sequence',
  name: 'Sequence',
  fallback: 'participant',
  usual: 'participant',
  quick: ['participant', 'actor', 'database', 'queue', 'external'],
  chips: [],
  lines: { name: 'Message', solid: 'Call', dashed: 'Reply or async' },
  arrows: 'forward',
  direction: 'right',
  about: 'messages between people and parts of a system, in time order from top to bottom',
  kinds: [
    k('Participants', '#7c3aed', 'actor', 'Actor', 'user', ['user', 'person', 'customer'], 'a person'),
    k('Participants', '#4f46e5', 'participant', 'Participant', 'service', ['service', 'object', 'component', 'system', 'lifeline', 'server', 'app'], 'a part of the system'),
    k('Participants', '#2563eb', 'web', 'Web or mobile app', 'web', ['browser', 'frontend', 'client', 'mobile'], 'an app people use'),
    k('Participants', '#ea580c', 'database', 'Database', 'database', ['db', 'store', 'cache'], 'a database or cache'),
    k('Participants', '#db2777', 'queue', 'Queue', 'queue', ['topic', 'broker', 'bus'], 'a queue or topic'),
    k('Participants', '#9333ea', 'agent', 'AI agent', 'agent', ['ai', 'llm', 'model'], 'an AI agent or model'),
    k('Participants', '#475569', 'external', 'Outside system', 'external', ['thirdparty', 'partner', 'provider'], 'a system run by someone else'),
  ],
}

/** UML use case diagram: who uses the system and the key things they do with it, the scenarios of the 4+1 views. */
const useCase: Category = {
  id: 'usecase',
  name: 'Use case',
  fallback: 'usecase',
  usual: 'usecase',
  quick: ['usecase', 'actor', 'external', 'note'],
  chips: ['include', 'extend'],
  lines: { name: 'Line', solid: 'Takes part', dashed: 'Include or extend' },
  arrows: 'none',
  direction: 'right',
  about: 'who uses the system and the key things they do with it, inside the system boundary',
  kinds: [
    k('People and systems', '#7c3aed', 'actor', 'Actor', 'user', ['user', 'person', 'role', 'customer'], 'a person or role who uses the system'),
    k('People and systems', '#475569', 'external', 'Outside system', 'external', ['thirdparty', 'partner', 'provider'], 'another system that takes part'),
    { ...k('Use cases', '#0d9488', 'usecase', 'Use case', 'usecase', ['case', 'goal', 'scenario', 'feature', 'story'], 'something someone does with the system; name it with a verb, such as Place an order'), shape: 'oval' },
    k('Use cases', '#ca8a04', 'note', 'Note', 'note', ['comment', 'text'], 'a note on the drawing'),
    k('Groups', '#2563eb', 'group', 'System boundary', 'group', ['boundary', 'system', 'subject'], 'the system: put its use cases inside, and the actors outside', true),
  ],
}

export const CATEGORIES: Category[] = [softwareArchitecture, flowchart, network, dataModel, sequence, useCase]

export const ARCHITECTURE = 'software-architecture'
export const isCategory = (id: unknown) => CATEGORIES.some(c => c.id === id)
export const categoryOf = (id: string) => CATEGORIES.find(c => c.id === id) ?? CATEGORIES[0]

export function findKind(category: Category, word: string): Kind | undefined {
  const w = word.toLowerCase().replace(/[\s_-]/g, '')
  return category.kinds.find(x => x.kind === w) ?? category.kinds.find(x => x.aliases.includes(w))
}

export const kindOf = (category: Category, id: string): Kind =>
  category.kinds.find(x => x.kind === id) ?? category.kinds.find(x => x.kind === category.fallback)!
