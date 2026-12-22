const toCppLiteral = (value) => {
  if (Array.isArray(value)) return `{${value.map((item) => toCppLiteral(item)).join(', ')}}`;
  if (value === null) return 'INT_MIN';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value);
};

const typeMap = {
  int: 'int',
  long: 'long long',
  double: 'double',
  boolean: 'bool',
  String: 'string',
  'int[]': 'vector<int>',
  'int[][]': 'vector<vector<int>>',
  'List<Integer>': 'vector<int>',
  'List<List<Integer>>': 'vector<vector<int>>',
};

export const buildCppWrapper = ({ userCode, metadata, inputValues }) => {
  const parameterStatements = (metadata.parameters || []).map((parameter) => {
    if (parameter.type === 'TreeNode' || parameter.type === 'ListNode') {
      throw new Error(`C++ wrapper currently requires explicit metadata extensions for type ${parameter.type}`);
    }
    return `    ${typeMap[parameter.type] || parameter.type} ${parameter.name} = ${toCppLiteral(inputValues[parameter.name])};`;
  }).join('\n');

  const args = (metadata.parameters || []).map((parameter) => parameter.name).join(', ');
  const call = (metadata.freeFunction ? '' : 'solution.') + metadata.methodName + '(' + args + ')';
  return {
    language: 'cpp',
    fileName: 'main.cpp',
    image: 'cpp',
    sourceCode: `#include <bits/stdc++.h>
using namespace std;

${userCode}

template <typename T>
string formatOutput(const T& value) {
  std::ostringstream oss;
  oss << boolalpha << value;
  return oss.str();
}

template <typename T>
string formatOutput(const vector<T>& values) {
  string result = "[";
  for (size_t i = 0; i < values.size(); ++i) {
    if (i) result += ", ";
    result += formatOutput(values[i]);
  }
  result += "]";
  return result;
}

int main() {
${parameterStatements}
    ${metadata.freeFunction ? '' : (metadata.entryClass || 'Solution') + ' solution;'}
    ${metadata.returnType === 'void' ? call : 'cout << formatOutput(' + call + ')'};
    return 0;
}`,
    compile: 'g++ main.cpp -O2 -std=c++17 -o main',
    run: './main',
  };
};
