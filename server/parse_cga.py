"""Parse CGA files to extract attr definitions with annotations."""
import py7zr
import re
import tempfile
import os
import json

def parse_cga_attrs(cga_content: str) -> list:
    """Parse attr definitions from CGA source code."""
    lines = cga_content.split('\n')
    attrs = []
    current_annotations = []
    
    for line in lines:
        stripped = line.strip()
        # 收集注解
        if stripped.startswith('@'):
            current_annotations.append(stripped)
        elif stripped.startswith('attr '):
            # 解析 attr name = value
            match = re.match(r'attr\s+(\w+)\s*=\s*(.+)', stripped)
            if match:
                name = match.group(1)
                default_val = match.group(2).strip()
                
                # 解析注解
                parsed_ann = parse_annotations(current_annotations)
                
                attrs.append({
                    'name': name,
                    'default': default_val,
                    **parsed_ann
                })
            current_annotations = []
        elif stripped and not stripped.startswith('//'):
            current_annotations = []
    
    return attrs

def parse_annotations(annotations: list) -> dict:
    """Parse CGA annotations into structured data."""
    result = {
        'group': None,
        'description': None,
        'range': None,
        'order': None,
        'color': False,
        'file': False,
    }
    
    for ann in annotations:
        # @Group("GroupName")
        match = re.match(r'@Group\s*\(\s*"([^"]+)"\s*\)', ann)
        if match:
            result['group'] = match.group(1)
            continue
        
        # @Order(n)
        match = re.match(r'@Order\s*\(\s*(\d+)\s*\)', ann)
        if match:
            result['order'] = int(match.group(1))
            continue
        
        # @Range(min=0, max=100) or @Range("opt1", "opt2", ...)
        match = re.match(r'@Range\s*\((.+)\)', ann)
        if match:
            range_content = match.group(1)
            # 检查是否是枚举选项
            if '"' in range_content:
                options = re.findall(r'"([^"]+)"', range_content)
                result['range'] = {'type': 'enum', 'options': options}
            else:
                # 数值范围 min=0, max=100
                min_match = re.search(r'min\s*=\s*([\d.]+)', range_content)
                max_match = re.search(r'max\s*=\s*([\d.]+)', range_content)
                if min_match and max_match:
                    result['range'] = {
                        'type': 'number',
                        'min': float(min_match.group(1)),
                        'max': float(max_match.group(1))
                    }
            continue
        
        # @Description("...")
        match = re.match(r'@Description\s*\(\s*"([^"]+)"\s*\)', ann)
        if match:
            result['description'] = match.group(1)
            continue
        
        # @Color
        if ann.strip() == '@Color':
            result['color'] = True
            continue
        
        # @File
        if '@File' in ann:
            result['file'] = True
            continue
    
    return result

if __name__ == '__main__':
    rpk_path = r'G:\code\FakeCity\server\assets\rpk\Building.rpk'
    
    with py7zr.SevenZipFile(rpk_path, 'r') as archive:
        with tempfile.TemporaryDirectory() as tmpdir:
            # 提取所有 CGA 文件
            cga_files = [f.filename for f in archive.list() if f.filename.endswith('.cga')]
            archive.extract(tmpdir, cga_files)
            
            all_attrs = []
            for cga_file in cga_files:
                cga_path = os.path.join(tmpdir, cga_file)
                if os.path.exists(cga_path):
                    with open(cga_path, 'r', encoding='utf-8', errors='ignore') as f:
                        content = f.read()
                    attrs = parse_cga_attrs(content)
                    for a in attrs:
                        a['source'] = cga_file.split('/')[-1]
                    all_attrs.extend(attrs)
    
    # 按 group 分组输出
    groups = {}
    for a in all_attrs:
        g = a.get('group') or '未分组'
        if g not in groups:
            groups[g] = []
        groups[g].append(a)
    
    for group, attrs in sorted(groups.items()):
        print(f"\n{'='*50}")
        print(f"【{group}】")
        print('='*50)
        for a in attrs:
            print(f"\n  {a['name']}")
            print(f"    默认值: {a['default']}")
            if a.get('description'):
                print(f"    描述: {a['description']}")
            if a.get('range'):
                r = a['range']
                if r['type'] == 'enum':
                    print(f"    可选值: {', '.join(r['options'])}")
                else:
                    print(f"    范围: {r['min']} ~ {r['max']}")
            if a.get('color'):
                print(f"    类型: 颜色")
            if a.get('file'):
                print(f"    类型: 文件路径")
