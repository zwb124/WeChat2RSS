import { Injectable } from '@nestjs/common';

@Injectable()
export class AppService {
  getHello(): string {
    return `
    <div style="display:flex;justify-content:center;height:100%;align-items:center;font-size:24px;font-family:system-ui,sans-serif;">
      <div><strong>WeChat2RSS</strong><p style="font-size:14px;color:#667085;">微信公众号 RSS 订阅服务</p><a href="/dash">打开管理面板</a></div>
    </div>
    `;
  }
}
