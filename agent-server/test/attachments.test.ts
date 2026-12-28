import {test} from 'node:test';
import assert from 'node:assert/strict';
import {attachment} from '../src/attachments.ts';
import {deepseekAttachments} from '../src/deepseek-attachments.ts';

function input(extension:string, content:string, approved=true) {
  return new Request('https://example.org/', { method:'POST', headers:{Authorization:'Bearer synthetic','Content-Type':'application/json'},
    body:JSON.stringify({extension, content:btoa(content), question:'总结', approved}) });
}

test('原件字节不变，设备身份不转交给适配器', async()=>{
  for(const [ext,raw] of Object.entries({pdf:'%PDF-1.7',docx:'PK\x03\x04word/document.xml',md:'# demo',png:'\x89PNG\r\n\x1a\n',jpg:'\xff\xd8\xff',webp:'RIFF1234WEBP'})){
    const result=await attachment(input(ext,raw), {async fetch(req){
      assert.equal(req.headers.get('Authorization'),null);
      assert.deepEqual(await req.json(),{extension:ext, content:btoa(raw),question:'总结'});
      return Response.json({answer:'模拟回答'});
    }});
    assert.deepEqual(await result.json(),{answer:'模拟回答'});
  }
});
test('未启用、未确认、伪装和超限文件不转交，服务异常不回显',async()=>{
  let calls=0;
  const provider={async fetch(){calls++;throw Error('secret')}};
  assert.equal((await attachment(input('md','x'))).status,503);
  for(const req of [input('md','x',false),input('png','x'),input('exe','x'),input('md','x'.repeat(4194305))])
    assert.equal((await attachment(req,provider)).status,400);
  assert.equal(calls,0);
  const response=await attachment(input('txt','demo'),provider);
  assert.equal(calls,1);
  assert.equal(response.status,503);
  assert.ok(!(await response.text()).includes('secret'));
});

test('图片和文本直接传递，文档解析后删除，不传设备凭据', async()=>{
  for(const [ext,raw] of Object.entries({pdf:'%PDF-demo',docx:'PK\x03\x04word/document.xml',md:'hello',markdown:'hello',txt:'hello',png:'\x89PNG\r\n\x1a\n',jpg:'\xff\xd8\xff',jpeg:'\xff\xd8\xff',webp:'RIFF1234WEBP'})){
    const doc=['pdf','docx'].includes(ext);
    const calls:string[]=[];
    const provider=deepseekAttachments('mock',async(url,init)=>{
      calls.push(String(url));
      assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer mock');
      assert.equal(init?.redirect,'manual');
      if(init?.method==='DELETE')return Response.json({deleted:true});
      if(init?.body instanceof FormData){
        assert.equal(init.body.get('expires_after[seconds]'),'3600');
        assert.equal(init.body.get('purpose'),'rich_layout_recognition');
        assert.equal(await (init.body.get('file') as File).text(),raw);
        return Response.json({id:'file-api-example'});
      }
      const data=JSON.parse(String(init?.body));
      assert.equal(data.model,'deepseek-flash');
      const [part,q]=data.messages[1].content;
      assert.equal(q.text,'总结');
      if(doc)assert.deepEqual(part,{type:'file',file_id:'file-api-example'});
      else if(raw==='hello')assert.ok(part.text.endsWith(raw));
      else assert.equal(part.image_url.url,'data:image/'+(ext==='jpg'?'jpeg':ext)+';base64,'+btoa(raw));
      return Response.json({choices:[{finish_reason:'stop',message:{content:'合成回答'}}]});
    });
    assert.deepEqual(await (await attachment(input(ext,raw),provider)).json(),{answer:'合成回答'});
    const chat='https://api.deepseek.com/chat/completions';
    assert.deepEqual(calls,doc?['https://api.deepseek.com/files',chat,'https://api.deepseek.com/files/file-api-example']:[chat]);
  }
});

test('模型失败时也删除暂存文档且不重复提问',async()=>{
  const methods:string[]=[];
  const provider=deepseekAttachments('mock',async(_,init)=>{
    methods.push(init!.method!);
    if(init?.body instanceof FormData)return Response.json({id:'file-api-test'});
    if(init?.method==='DELETE')return Response.json({});
    throw Error('模拟中断');
  });
  assert.equal((await attachment(input('pdf','%PDF-test'),provider)).status,503);
  assert.deepEqual(methods,['POST','POST','DELETE']);
});
