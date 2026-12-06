from deepagents import SubAgent

from agent.prompts import sub_agents_content
from tools.ragflow_tools import get_assistants_list, ask_question

knowledge_base_agent: SubAgent = {
    "name": sub_agents_content["ragflow"]["name"],
    "description": sub_agents_content["ragflow"]["description"],
    "system_prompt": sub_agents_content["ragflow"]["system_prompt"],
    "tools": [get_assistants_list, ask_question],
}
