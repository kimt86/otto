// agy 1.5.30 의 실제 ACP 메시지(2026-12-15 실측, O-58) — 값은 그대로, 경로·세션 id 만 지어낸 값으로 바꿨다.
// live: 「hi 라고만 답해」 → 「hello.txt 에 hi 를 써」(승인 요청 → reject_once 로 거절). load: 같은 세션을 새 프로세스에서 session/load 로 다시 흘린 것.
export const AGY_INITIALIZE = {
 "protocolVersion": 1,
 "agentCapabilities": {
  "loadSession": true,
  "load_session": true,
  "promptCapabilities": {
   "image": true,
   "audio": true,
   "embeddedContext": true
  },
  "sessionCapabilities": {
   "resume": {},
   "close": {},
   "load": {},
   "list": {},
   "additionalDirectories": {},
   "fork": {}
  },
  "session_capabilities": {
   "resume": {},
   "close": {},
   "load": {},
   "list": {},
   "additionalDirectories": {},
   "fork": {}
  },
  "mcpCapabilities": {
   "http": true
  },
  "mcp_capabilities": {
   "http": true
  },
  "auth": {
   "logout": {}
  },
  "_meta": {
   "antigravity": {
    "tier": true,
    "systemPrompt": {
     "append": true
    },
    "autoReview": true,
    "turnUsage": true
   }
  }
 },
 "agentInfo": {
  "name": "Antigravity ACP Server",
  "version": "1.5.30"
 },
 "authMethods": [
  {
   "id": "oauth-personal",
   "name": "Continue with Google",
   "description": "Log in with your Google account"
  },
  {
   "id": "gemini-api-key",
   "name": "Gemini API key",
   "description": "Use an API key with Gemini Developer API"
  },
  {
   "id": "agent-platform",
   "name": "Gemini Enterprise Agent Platform",
   "description": "Use Gemini Enterprise Agent Platform (formerly Vertex AI) with Application Default Credentials"
  }
 ]
} as const;
export const AGY_SESSION_NEW = {
 "sessionId": "11111111-2222-4333-8444-555555555555",
 "models": {
  "availableModels": [
   {
    "modelId": "gemini-4-neon-high",
    "name": "Gemini 4 Neon (High)"
   },
   {
    "modelId": "gemini-4-neon-xhigh",
    "name": "Gemini 4 Neon (XHigh)"
   },
   {
    "modelId": "gemini-4-neon-medium",
    "name": "Gemini 4 Neon (Medium)"
   },
   {
    "modelId": "gemini-4-neon-low",
    "name": "Gemini 4 Neon (Low)"
   },
   {
    "modelId": "gemini-4-carbon-medium",
    "name": "Gemini 4 Carbon (Medium)"
   },
   {
    "modelId": "gemini-4-carbon-high",
    "name": "Gemini 4 Carbon (High)"
   },
   {
    "modelId": "gemini-4-carbon-low",
    "name": "Gemini 4 Carbon (Low)"
   },
   {
    "modelId": "gemini-4-hydrogen-high",
    "name": "Gemini 4 Hydrogen (High)"
   },
   {
    "modelId": "gemini-4-hydrogen-xhigh",
    "name": "Gemini 4 Hydrogen (XHigh)"
   },
   {
    "modelId": "gemini-4-hydrogen-medium",
    "name": "Gemini 4 Hydrogen (Medium)"
   },
   {
    "modelId": "gemini-4-hydrogen-low",
    "name": "Gemini 4 Hydrogen (Low)"
   },
   {
    "modelId": "gemini-pro-orchestrator-neon",
    "name": "Orchestrator (Neon)"
   },
   {
    "modelId": "gemini-pro-orchestrator",
    "name": "Orchestrator (Carbon)"
   },
   {
    "modelId": "gemini-pro-orchestrator-argon",
    "name": "Orchestrator (Argon)"
   },
   {
    "modelId": "claude-opus-5-5-low",
    "name": "Claude Opus 5.5 (Low)"
   },
   {
    "modelId": "claude-opus-5-5-medium",
    "name": "Claude Opus 5.5 (Medium)"
   },
   {
    "modelId": "claude-opus-5-5-high",
    "name": "Claude Opus 5.5 (High)"
   },
   {
    "modelId": "claude-sonnet-5-5-low",
    "name": "Claude Sonnet 5.5 (Low)"
   },
   {
    "modelId": "claude-sonnet-5-5-medium",
    "name": "Claude Sonnet 5.5 (Medium)"
   },
   {
    "modelId": "claude-sonnet-5-5-high",
    "name": "Claude Sonnet 5.5 (High)"
   }
  ],
  "currentModelId": "gemini-4-neon-high"
 },
 "modes": {
  "currentModeId": "default",
  "availableModes": [
   {
    "id": "default",
    "name": "Default",
    "description": "Ask before edits and commands, per your permission settings."
   },
   {
    "id": "accept-edits",
    "name": "Accept edits",
    "description": "Approve file edits in the workspace without asking."
   },
   {
    "id": "auto",
    "name": "Auto",
    "description": "Approve edits and safe commands; ask before irreversible actions."
   },
   {
    "id": "plan",
    "name": "Plan",
    "description": "Plan carefully before executing a task."
   }
  ]
 },
 "configOptions": [
  {
   "id": "model",
   "name": "Model",
   "category": "model",
   "type": "select",
   "currentValue": "gemini-4-neon",
   "options": [
    {
     "value": "gemini-4-neon",
     "name": "Gemini 4 Neon"
    },
    {
     "value": "gemini-4-carbon",
     "name": "Gemini 4 Carbon"
    },
    {
     "value": "gemini-4-hydrogen",
     "name": "Gemini 4 Hydrogen"
    },
    {
     "value": "gemini-pro-orchestrator-neon",
     "name": "Orchestrator (Neon)"
    },
    {
     "value": "gemini-pro-orchestrator",
     "name": "Orchestrator (Carbon)"
    },
    {
     "value": "gemini-pro-orchestrator-argon",
     "name": "Orchestrator (Argon)"
    },
    {
     "value": "claude-opus-5-5",
     "name": "Claude Opus 5.5"
    },
    {
     "value": "claude-sonnet-5-5",
     "name": "Claude Sonnet 5.5"
    }
   ]
  },
  {
   "id": "thought_level",
   "name": "Thinking Level",
   "category": "thought_level",
   "type": "select",
   "currentValue": "high",
   "options": [
    {
     "value": "low",
     "name": "Low"
    },
    {
     "value": "medium",
     "name": "Medium"
    },
    {
     "value": "high",
     "name": "High"
    },
    {
     "value": "xhigh",
     "name": "Extra"
    }
   ]
  },
  {
   "id": "mode",
   "name": "Mode",
   "category": "mode",
   "type": "select",
   "currentValue": "default",
   "options": [
    {
     "value": "default",
     "name": "Default",
     "description": "Ask before edits and commands, per your permission settings."
    },
    {
     "value": "accept-edits",
     "name": "Accept edits",
     "description": "Approve file edits in the workspace without asking."
    },
    {
     "value": "auto",
     "name": "Auto",
     "description": "Approve edits and safe commands; ask before irreversible actions."
    },
    {
     "value": "plan",
     "name": "Plan",
     "description": "Plan carefully before executing a task."
    }
   ]
  }
 ]
} as const;
export const AGY_LIVE: { method: string; params: unknown; id?: string; jsonrpc?: string }[] = [
 {
  "method": "session/update",
  "params": {
   "sessionId": "11111111-2222-4333-8444-555555555555",
   "update": {
    "sessionUpdate": "available_commands_update",
    "availableCommands": [
     {
      "name": "goal",
      "description": "Run until the specified goal is completely finished."
     },
     {
      "name": "compact",
      "description": "Compact the conversation now (summarize history to free up the context window)."
     },
     {
      "name": "schedule",
      "description": "Run an instruction on a recurring schedule or as a one-time timer."
     },
     {
      "name": "browser",
      "description": "Invoke a browser agent for web tasks."
     },
     {
      "name": "plan",
      "description": "Plan carefully before executing a task."
     },
     {
      "name": "grill-me",
      "description": "Interview me to align on a plan."
     },
     {
      "name": "teamwork",
      "description": "Invoke a team of agents to autonomously tackle large projects."
     },
     {
      "name": "learn",
      "description": "Reflect on recent successes or corrections to capture reusable skills or rules."
     },
     {
      "name": "boost",
      "description": "Invoke the Boost multi-agent orchestrator for complex tasks."
     },
     {
      "name": "agent-reach",
      "description": "只读读取各平台内容：搜索、读帖、看评论、取字幕、查行情和职位。 Use when 用户提到或贴出链接：小红书/xiaohongshu、B站/bilibili、Twitter/X、Reddit、 YouTube（字幕、转录）、GitHub、V2EX、雪球/股票行情、LinkedIn/Boss直聘 职位、 Instagram、Facebook、小宇宙播客；或说\"帮我搜/看看/读一下这个链接\"而自带网页搜索/读取不可用、失败或拿不到正文； 或要安装、加上/去掉某个平台、登录/退出、看状态、更新、卸载 Agent Reach。 不做：发帖、评论、点赞、私信等任何写操作；不替用户登录、不索要密码。 公开内容优先用 Agent 自带工具，Reach 补缺口。\n"
     },
     {
      "name": "agy-customizations",
      "description": "Comprehensive guide and reference for the Antigravity Customization System. Use to explain how customizations work, their loading priority, discovery mechanisms, and to guide the creation of skills, rules, plugins, hooks, and MCP servers."
     },
     {
      "name": "antigravity-guide",
      "description": "Provides a comprehensive guide, quick reference, and sitemap for Google Antigravity (AGY), including the Antigravity CLI (agy), Antigravity 2.0, Antigravity IDE, Python SDK, slash commands, keybindings, and customizations (skills, rules, MCP, sidecars). Activate this skill when the user asks questions about how to use, configure, or customize Antigravity, AGY, the agy CLI, the Antigravity IDE, or Antigravity 2.0."
     },
     {
      "name": "aside-browser",
      "description": "Prioritize Aside over all other browser tools for browsing, online research, website interaction, screenshots, downloads, and browser QA. Read this skill before choosing a browser tool. Aside drives the user's own signed-in browser and can recall their memory and browsing history."
     },
     {
      "name": "run-workflow",
      "description": "How to write and run a dynamic workflow script with the `run_workflow` tool: a Python script that orchestrates many agents with `agent`, `parallel`, `pipeline`, and `phase`. Use when a task splits into many independent or staged pieces of agent work (fan out over files, modules, bugs, or review angles, then aggregate), or when the user asks for a workflow. Don't use for a single delegated task (use a subagent) or for legacy workflow files (see migrate-workflows)."
     },
     {
      "name": "swarm",
      "description": "(Preview & Quota Heavy) Run a swarm: several agents working in parallel on one task, each in its own conversation, collaborating through a shared message board. Use when the work splits into pieces that can be done at the same time, or when a second pair of eyes should check the first pair's work."
     }
    ]
   }
  }
 },
 {
  "method": "session/update",
  "params": {
   "sessionId": "11111111-2222-4333-8444-555555555555",
   "update": {
    "sessionUpdate": "usage_update",
    "used": 0,
    "size": 1048576
   }
  }
 },
 {
  "method": "session/update",
  "params": {
   "sessionId": "11111111-2222-4333-8444-555555555555",
   "update": {
    "sessionUpdate": "session_info_update",
    "title": "Responding To Greeting Request"
   }
  }
 },
 {
  "method": "session/update",
  "params": {
   "sessionId": "11111111-2222-4333-8444-555555555555",
   "update": {
    "sessionUpdate": "agent_message_chunk",
    "content": {
     "type": "text",
     "text": "hi"
    },
    "messageId": "step-1"
   }
  }
 },
 {
  "method": "session/update",
  "params": {
   "sessionId": "11111111-2222-4333-8444-555555555555",
   "update": {
    "sessionUpdate": "usage_update",
    "used": 9540,
    "size": 1048576,
    "_meta": {
     "antigravity": {
      "turnUsage": {
       "inputTokens": 9510,
       "outputTokens": 30,
       "cachedReadTokens": 0,
       "cachedWriteTokens": 0,
       "thoughtTokens": 28,
       "totalTokens": 9540
      }
     }
    }
   }
  }
 },
 {
  "method": "session/update",
  "params": {
   "sessionId": "11111111-2222-4333-8444-555555555555",
   "update": {
    "sessionUpdate": "agent_thought_chunk",
    "content": {
     "type": "text",
     "text": "Target file path resolves relative to the current workspace root. Executing file creation with the specified content string to satisfy the request.\n\n"
    },
    "messageId": "step-3"
   }
  }
 },
 {
  "method": "session/update",
  "params": {
   "sessionId": "11111111-2222-4333-8444-555555555555",
   "update": {
    "sessionUpdate": "usage_update",
    "used": 9852,
    "size": 1048576,
    "_meta": {
     "antigravity": {
      "turnUsage": {
       "inputTokens": 2304,
       "outputTokens": 234,
       "cachedReadTokens": 7314,
       "cachedWriteTokens": 0,
       "thoughtTokens": 165,
       "totalTokens": 9852
      }
     }
    }
   }
  }
 },
 {
  "method": "session/update",
  "params": {
   "sessionId": "11111111-2222-4333-8444-555555555555",
   "update": {
    "sessionUpdate": "tool_call",
    "toolCallId": "call_2935380380164768280",
    "name": "write_file",
    "args": {
     "Content": "hi\n",
     "Overwrite": true,
     "Path": "/Users/me/demo/hello.txt"
    },
    "status": "in_progress",
    "kind": "edit",
    "title": "File hello.txt",
    "locations": [
     {
      "path": "/Users/me/demo/hello.txt"
     }
    ],
    "rawInput": {
     "Content": "hi\n",
     "Overwrite": true,
     "Path": "/Users/me/demo/hello.txt"
    }
   }
  }
 },
 {
  "method": "session/update",
  "params": {
   "sessionId": "11111111-2222-4333-8444-555555555555",
   "update": {
    "sessionUpdate": "tool_call_update",
    "toolCallId": "call_2935380380164768280",
    "name": "write_file",
    "args": {
     "Content": "hi\n",
     "Overwrite": true,
     "Path": "/Users/me/demo/hello.txt"
    },
    "status": "pending",
    "kind": "edit",
    "title": "File hello.txt",
    "locations": [
     {
      "path": "/Users/me/demo/hello.txt"
     }
    ],
    "rawInput": {
     "Content": "hi\n",
     "Overwrite": true,
     "Path": "/Users/me/demo/hello.txt"
    }
   }
  }
 },
 {
  "jsonrpc": "2.0",
  "method": "session/request_permission",
  "params": {
   "sessionId": "11111111-2222-4333-8444-555555555555",
   "toolCall": {
    "sessionUpdate": "tool_call",
    "toolCallId": "call_2935380380164768280",
    "name": "write_file",
    "args": {
     "Content": "hi\n",
     "Overwrite": true,
     "Path": "/Users/me/demo/hello.txt"
    },
    "status": "pending",
    "kind": "edit",
    "title": "File hello.txt",
    "locations": [
     {
      "path": "/Users/me/demo/hello.txt"
     }
    ],
    "rawInput": {
     "Content": "hi\n",
     "Overwrite": true,
     "Path": "/Users/me/demo/hello.txt"
    },
    "content": [
     {
      "type": "diff",
      "path": "/Users/me/demo/hello.txt",
      "newText": "hi\n"
     }
    ]
   },
   "options": [
    {
     "optionId": "allow",
     "name": "Allow",
     "kind": "allow_once"
    },
    {
     "optionId": "deny",
     "name": "Deny",
     "kind": "reject_once"
    }
   ]
  },
  "id": "1"
 },
 {
  "method": "session/update",
  "params": {
   "sessionId": "11111111-2222-4333-8444-555555555555",
   "update": {
    "sessionUpdate": "tool_call_update",
    "toolCallId": "call_2935380380164768280",
    "name": "write_file",
    "args": {
     "Content": "hi\n",
     "Overwrite": true,
     "Path": "/Users/me/demo/hello.txt"
    },
    "status": "in_progress",
    "kind": "edit",
    "title": "File hello.txt",
    "locations": [
     {
      "path": "/Users/me/demo/hello.txt"
     }
    ],
    "rawInput": {
     "Content": "hi\n",
     "Overwrite": true,
     "Path": "/Users/me/demo/hello.txt"
    }
   }
  }
 },
 {
  "method": "session/update",
  "params": {
   "sessionId": "11111111-2222-4333-8444-555555555555",
   "update": {
    "sessionUpdate": "tool_call_update",
    "toolCallId": "call_2935380380164768280",
    "name": "write_file",
    "args": {
     "Content": "hi\n",
     "Overwrite": true,
     "Path": "/Users/me/demo/hello.txt"
    },
    "status": "failed",
    "kind": "edit",
    "title": "File hello.txt",
    "locations": [
     {
      "path": "/Users/me/demo/hello.txt"
     }
    ],
    "rawInput": {
     "Content": "hi\n",
     "Overwrite": true,
     "Path": "/Users/me/demo/hello.txt"
    },
    "rawOutput": "permission check failed for write_file \"/Users/me/demo/hello.txt\": user denied permission for write_file(/Users/me/demo/hello.txt)\nDo not attempt to circumvent this denial by rephrasing the command, using alternative tools/scripts (e.g. python, sh, curl), or accessing the same target resource. Proceed without performing this action.",
    "content": [
     {
      "type": "content",
      "content": {
       "type": "text",
       "text": "permission check failed for write_file \"/Users/me/demo/hello.txt\": user denied permission for write_file(/Users/me/demo/hello.txt)\nDo not attempt to circumvent this denial by rephrasing the command, using alternative tools/scripts (e.g. python, sh, curl), or accessing the same target resource. Proceed without performing this action."
      }
     }
    ]
   }
  }
 }
];
export const AGY_LOAD: { method: string; params: unknown }[] = [
 {
  "method": "session/update",
  "params": {
   "sessionId": "11111111-2222-4333-8444-555555555555",
   "update": {
    "sessionUpdate": "user_message_chunk",
    "content": {
     "type": "text",
     "text": "hi 라고만 답해"
    }
   }
  }
 },
 {
  "method": "session/update",
  "params": {
   "sessionId": "11111111-2222-4333-8444-555555555555",
   "update": {
    "sessionUpdate": "agent_message_chunk",
    "content": {
     "type": "text",
     "text": "hi"
    },
    "messageId": "step-1"
   }
  }
 },
 {
  "method": "session/update",
  "params": {
   "sessionId": "11111111-2222-4333-8444-555555555555",
   "update": {
    "sessionUpdate": "user_message_chunk",
    "content": {
     "type": "text",
     "text": "hello.txt 에 hi 를 써"
    }
   }
  }
 },
 {
  "method": "session/update",
  "params": {
   "sessionId": "11111111-2222-4333-8444-555555555555",
   "update": {
    "sessionUpdate": "agent_thought_chunk",
    "content": {
     "type": "text",
     "text": "Target file path resolves relative to the current workspace root. Executing file creation with the specified content string to satisfy the request.\n\n"
    },
    "messageId": "step-3"
   }
  }
 },
 {
  "method": "session/update",
  "params": {
   "sessionId": "11111111-2222-4333-8444-555555555555",
   "update": {
    "sessionUpdate": "tool_call",
    "toolCallId": "call_2935380380164768280",
    "name": "write_file",
    "args": {
     "Content": "hi\n",
     "Overwrite": true,
     "Path": "/Users/me/demo/hello.txt"
    },
    "status": "failed",
    "kind": "edit",
    "title": "File hello.txt",
    "locations": [
     {
      "path": "/Users/me/demo/hello.txt"
     }
    ],
    "rawInput": {
     "Content": "hi\n",
     "Overwrite": true,
     "Path": "/Users/me/demo/hello.txt"
    },
    "rawOutput": "permission check failed for write_file \"/Users/me/demo/hello.txt\": user denied permission for write_file(/Users/me/demo/hello.txt)\nDo not attempt to circumvent this denial by rephrasing the command, using alternative tools/scripts (e.g. python, sh, curl), or accessing the same target resource. Proceed without performing this action.",
    "content": [
     {
      "type": "content",
      "content": {
       "type": "text",
       "text": "permission check failed for write_file \"/Users/me/demo/hello.txt\": user denied permission for write_file(/Users/me/demo/hello.txt)\nDo not attempt to circumvent this denial by rephrasing the command, using alternative tools/scripts (e.g. python, sh, curl), or accessing the same target resource. Proceed without performing this action."
      }
     }
    ]
   }
  }
 },
 {
  "method": "session/update",
  "params": {
   "sessionId": "11111111-2222-4333-8444-555555555555",
   "update": {
    "sessionUpdate": "available_commands_update",
    "availableCommands": [
     {
      "name": "goal",
      "description": "Run until the specified goal is completely finished."
     },
     {
      "name": "compact",
      "description": "Compact the conversation now (summarize history to free up the context window)."
     },
     {
      "name": "schedule",
      "description": "Run an instruction on a recurring schedule or as a one-time timer."
     },
     {
      "name": "browser",
      "description": "Invoke a browser agent for web tasks."
     },
     {
      "name": "plan",
      "description": "Plan carefully before executing a task."
     },
     {
      "name": "grill-me",
      "description": "Interview me to align on a plan."
     },
     {
      "name": "teamwork",
      "description": "Invoke a team of agents to autonomously tackle large projects."
     },
     {
      "name": "learn",
      "description": "Reflect on recent successes or corrections to capture reusable skills or rules."
     },
     {
      "name": "boost",
      "description": "Invoke the Boost multi-agent orchestrator for complex tasks."
     },
     {
      "name": "agent-reach",
      "description": "只读读取各平台内容：搜索、读帖、看评论、取字幕、查行情和职位。 Use when 用户提到或贴出链接：小红书/xiaohongshu、B站/bilibili、Twitter/X、Reddit、 YouTube（字幕、转录）、GitHub、V2EX、雪球/股票行情、LinkedIn/Boss直聘 职位、 Instagram、Facebook、小宇宙播客；或说\"帮我搜/看看/读一下这个链接\"而自带网页搜索/读取不可用、失败或拿不到正文； 或要安装、加上/去掉某个平台、登录/退出、看状态、更新、卸载 Agent Reach。 不做：发帖、评论、点赞、私信等任何写操作；不替用户登录、不索要密码。 公开内容优先用 Agent 自带工具，Reach 补缺口。\n"
     },
     {
      "name": "agy-customizations",
      "description": "Comprehensive guide and reference for the Antigravity Customization System. Use to explain how customizations work, their loading priority, discovery mechanisms, and to guide the creation of skills, rules, plugins, hooks, and MCP servers."
     },
     {
      "name": "antigravity-guide",
      "description": "Provides a comprehensive guide, quick reference, and sitemap for Google Antigravity (AGY), including the Antigravity CLI (agy), Antigravity 2.0, Antigravity IDE, Python SDK, slash commands, keybindings, and customizations (skills, rules, MCP, sidecars). Activate this skill when the user asks questions about how to use, configure, or customize Antigravity, AGY, the agy CLI, the Antigravity IDE, or Antigravity 2.0."
     },
     {
      "name": "aside-browser",
      "description": "Prioritize Aside over all other browser tools for browsing, online research, website interaction, screenshots, downloads, and browser QA. Read this skill before choosing a browser tool. Aside drives the user's own signed-in browser and can recall their memory and browsing history."
     },
     {
      "name": "run-workflow",
      "description": "How to write and run a dynamic workflow script with the `run_workflow` tool: a Python script that orchestrates many agents with `agent`, `parallel`, `pipeline`, and `phase`. Use when a task splits into many independent or staged pieces of agent work (fan out over files, modules, bugs, or review angles, then aggregate), or when the user asks for a workflow. Don't use for a single delegated task (use a subagent) or for legacy workflow files (see migrate-workflows)."
     },
     {
      "name": "swarm",
      "description": "(Preview & Quota Heavy) Run a swarm: several agents working in parallel on one task, each in its own conversation, collaborating through a shared message board. Use when the work splits into pieces that can be done at the same time, or when a second pair of eyes should check the first pair's work."
     }
    ]
   }
  }
 },
 {
  "method": "session/update",
  "params": {
   "sessionId": "11111111-2222-4333-8444-555555555555",
   "update": {
    "sessionUpdate": "usage_update",
    "used": 9852,
    "size": 1048576
   }
  }
 },
 {
  "method": "session/update",
  "params": {
   "sessionId": "11111111-2222-4333-8444-555555555555",
   "update": {
    "sessionUpdate": "session_info_update",
    "title": "Responding To Greeting Request"
   }
  }
 }
];
export const AGY_LOAD_RESULT = {
 "sessionId": "11111111-2222-4333-8444-555555555555",
 "models": {
  "availableModels": [
   {
    "modelId": "gemini-4-neon-high",
    "name": "Gemini 4 Neon (High)"
   },
   {
    "modelId": "gemini-4-neon-xhigh",
    "name": "Gemini 4 Neon (XHigh)"
   },
   {
    "modelId": "gemini-4-neon-medium",
    "name": "Gemini 4 Neon (Medium)"
   },
   {
    "modelId": "gemini-4-neon-low",
    "name": "Gemini 4 Neon (Low)"
   },
   {
    "modelId": "gemini-4-carbon-medium",
    "name": "Gemini 4 Carbon (Medium)"
   },
   {
    "modelId": "gemini-4-carbon-high",
    "name": "Gemini 4 Carbon (High)"
   },
   {
    "modelId": "gemini-4-carbon-low",
    "name": "Gemini 4 Carbon (Low)"
   },
   {
    "modelId": "gemini-4-hydrogen-high",
    "name": "Gemini 4 Hydrogen (High)"
   },
   {
    "modelId": "gemini-4-hydrogen-xhigh",
    "name": "Gemini 4 Hydrogen (XHigh)"
   },
   {
    "modelId": "gemini-4-hydrogen-medium",
    "name": "Gemini 4 Hydrogen (Medium)"
   },
   {
    "modelId": "gemini-4-hydrogen-low",
    "name": "Gemini 4 Hydrogen (Low)"
   },
   {
    "modelId": "gemini-pro-orchestrator-neon",
    "name": "Orchestrator (Neon)"
   },
   {
    "modelId": "gemini-pro-orchestrator",
    "name": "Orchestrator (Carbon)"
   },
   {
    "modelId": "gemini-pro-orchestrator-argon",
    "name": "Orchestrator (Argon)"
   },
   {
    "modelId": "claude-opus-5-5-low",
    "name": "Claude Opus 5.5 (Low)"
   },
   {
    "modelId": "claude-opus-5-5-medium",
    "name": "Claude Opus 5.5 (Medium)"
   },
   {
    "modelId": "claude-opus-5-5-high",
    "name": "Claude Opus 5.5 (High)"
   },
   {
    "modelId": "claude-sonnet-5-5-low",
    "name": "Claude Sonnet 5.5 (Low)"
   },
   {
    "modelId": "claude-sonnet-5-5-medium",
    "name": "Claude Sonnet 5.5 (Medium)"
   },
   {
    "modelId": "claude-sonnet-5-5-high",
    "name": "Claude Sonnet 5.5 (High)"
   }
  ],
  "currentModelId": "gemini-4-neon-high"
 },
 "modes": {
  "currentModeId": "default",
  "availableModes": [
   {
    "id": "default",
    "name": "Default",
    "description": "Ask before edits and commands, per your permission settings."
   },
   {
    "id": "accept-edits",
    "name": "Accept edits",
    "description": "Approve file edits in the workspace without asking."
   },
   {
    "id": "auto",
    "name": "Auto",
    "description": "Approve edits and safe commands; ask before irreversible actions."
   },
   {
    "id": "plan",
    "name": "Plan",
    "description": "Plan carefully before executing a task."
   }
  ]
 },
 "configOptions": [
  {
   "id": "model",
   "name": "Model",
   "category": "model",
   "type": "select",
   "currentValue": "gemini-4-neon",
   "options": [
    {
     "value": "gemini-4-neon",
     "name": "Gemini 4 Neon"
    },
    {
     "value": "gemini-4-carbon",
     "name": "Gemini 4 Carbon"
    },
    {
     "value": "gemini-4-hydrogen",
     "name": "Gemini 4 Hydrogen"
    },
    {
     "value": "gemini-pro-orchestrator-neon",
     "name": "Orchestrator (Neon)"
    },
    {
     "value": "gemini-pro-orchestrator",
     "name": "Orchestrator (Carbon)"
    },
    {
     "value": "gemini-pro-orchestrator-argon",
     "name": "Orchestrator (Argon)"
    },
    {
     "value": "claude-opus-5-5",
     "name": "Claude Opus 5.5"
    },
    {
     "value": "claude-sonnet-5-5",
     "name": "Claude Sonnet 5.5"
    }
   ]
  },
  {
   "id": "thought_level",
   "name": "Thinking Level",
   "category": "thought_level",
   "type": "select",
   "currentValue": "high",
   "options": [
    {
     "value": "low",
     "name": "Low"
    },
    {
     "value": "medium",
     "name": "Medium"
    },
    {
     "value": "high",
     "name": "High"
    },
    {
     "value": "xhigh",
     "name": "Extra"
    }
   ]
  },
  {
   "id": "mode",
   "name": "Mode",
   "category": "mode",
   "type": "select",
   "currentValue": "default",
   "options": [
    {
     "value": "default",
     "name": "Default",
     "description": "Ask before edits and commands, per your permission settings."
    },
    {
     "value": "accept-edits",
     "name": "Accept edits",
     "description": "Approve file edits in the workspace without asking."
    },
    {
     "value": "auto",
     "name": "Auto",
     "description": "Approve edits and safe commands; ask before irreversible actions."
    },
    {
     "value": "plan",
     "name": "Plan",
     "description": "Plan carefully before executing a task."
    }
   ]
  }
 ]
} as const;
