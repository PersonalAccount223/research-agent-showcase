# 目标加载yaml中的数据，供创建主和子智能体使用
import yaml
from pathlib import Path


# 定义一个加载函数，配置文件yaml加载成字典
def load_yaml(file_path):
    """
    加载yaml文件并返回字典
    :param file_path: yaml文件路径
    :return: 字典
    """
    with open(file_path, "r", encoding="utf-8") as f:
        data = yaml.safe_load(f)
    return data


# 尝试读取主和子智能体的配置文件和数据
# 项目的根地址
project_root_path = Path(__file__).parents[1]
yaml_file_path = project_root_path / "prompt" / "prompts.yaml"
prompt_yaml_content = load_yaml(yaml_file_path)

# main_agnent_content
main_agent_content = prompt_yaml_content["main_agent"]
# sub_agents_content
sub_agents_content = prompt_yaml_content["sub_agents"]
