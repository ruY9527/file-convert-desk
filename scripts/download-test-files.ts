import * as fs from 'fs';
import * as path from 'path';
import * as https from 'https';
import * as http from 'http';

const fixturesDir = path.join(__dirname, '..', 'tests', 'fixtures');

interface TestFile {
  name: string;
  url: string;
  description: string;
}

const testFiles: TestFile[] = [
  {
    name: 'sample.pdf',
    url: 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf',
    description: '示例 PDF 文件'
  },
  {
    name: 'sample.docx',
    url: 'https://filesamples.com/samples/document/docx/sample1.docx',
    description: '示例 Word 文档'
  },
  {
    name: 'sample.md',
    url: 'https://raw.githubusercontent.com/adam-p/markdown-here/master/README.md',
    description: '示例 Markdown 文件'
  },
  {
    name: 'sample.html',
    url: 'https://www.w3.org/TR/html52/sample.html',
    description: '示例 HTML 文件'
  }
];

function downloadFile(url: string, destPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const protocol = url.startsWith('https') ? https : http;

    const request = protocol.get(url, (response) => {
      if (response.statusCode === 301 || response.statusCode === 302) {
        if (response.headers.location) {
          downloadFile(response.headers.location, destPath)
            .then(resolve)
            .catch(reject);
          return;
        }
      }

      if (response.statusCode !== 200) {
        reject(new Error(`下载失败，状态码: ${response.statusCode}`));
        return;
      }

      const fileStream = fs.createWriteStream(destPath);

      response.pipe(fileStream);

      fileStream.on('finish', () => {
        fileStream.close();
        resolve();
      });

      fileStream.on('error', (err) => {
        fs.unlink(destPath, () => {});
        reject(err);
      });
    });

    request.on('error', (err) => {
      reject(err);
    });

    request.setTimeout(30000, () => {
      request.destroy();
      reject(new Error('下载超时'));
    });
  });
}

async function downloadTestFiles() {
  if (!fs.existsSync(fixturesDir)) {
    fs.mkdirSync(fixturesDir, { recursive: true });
  }

  console.log('开始下载测试文件...\n');

  for (const file of testFiles) {
    const destPath = path.join(fixturesDir, file.name);

    if (fs.existsSync(destPath)) {
      console.log(`✓ ${file.name} 已存在，跳过`);
      continue;
    }

    console.log(`下载 ${file.description}...`);
    console.log(`  URL: ${file.url}`);

    try {
      await downloadFile(file.url, destPath);
      const stats = fs.statSync(destPath);
      console.log(`  ✓ 下载完成 (${(stats.size / 1024).toFixed(1)} KB)\n`);
    } catch (error) {
      console.error(`  ✗ 下载失败: ${error instanceof Error ? error.message : '未知错误'}\n`);
    }
  }

  console.log('测试文件下载完成！');
}

downloadTestFiles().catch(console.error);
