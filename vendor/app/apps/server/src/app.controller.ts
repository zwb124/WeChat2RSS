import { Controller, Get, Response, Render } from '@nestjs/common';
import { AppService } from './app.service';
import { ConfigService } from '@nestjs/config';
import { ConfigurationType } from './configuration';
import { Response as Res } from 'express';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    private readonly configService: ConfigService,
  ) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('/robots.txt')
  forRobot(): string {
    return 'User-agent:  *\nDisallow:  /';
  }

  @Get('favicon.ico')
  getFavicon(@Response() res: Res) {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="18" fill="#2563eb"/><path d="M10 18h9l7 25 7-25h8l7 25 7-25h9L52 49h-9l-7-22-7 22h-9z" fill="#fff"/></svg>';
    res.setHeader('Content-Type', 'image/svg+xml');
    res.send(svg);
  }

  @Get('/dash*')
  @Render('index.hbs')
  dashRender() {
    const { originUrl: wechat2rssServerOriginUrl } =
      this.configService.get<ConfigurationType['feed']>('feed')!;
    const { code } = this.configService.get<ConfigurationType['auth']>('auth')!;

    return {
      wechat2rssServerOriginUrl,
      enabledAuthCode: !!code,
      iconUrl: wechat2rssServerOriginUrl
        ? `${wechat2rssServerOriginUrl}/favicon.ico`
        : 'https://r2-assets.111965.xyz/wewe-rss.png',
    };
  }
}
