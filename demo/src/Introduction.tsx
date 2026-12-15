import { useEffect, useState } from 'react';
import { ArrowRight, CalendarBlank, DeviceMobile, FilmSlate, MoonStars, NotePencil, Sun } from '@phosphor-icons/react';
import { Brand } from './app/Cinema';
import './introduction.css';

const features = [
  {
    title: '收藏票根', Icon: FilmSlate, heading: '原票和海报，都留着。',
    copy: '拍下电影票，保存放映时间、影院和座位。找到匹配的海报后，你可以选它做封面，也能随时翻回原票。',
  },
  {
    title: '写下感受', Icon: NotePencil, heading: '记下当时不想忘的事。',
    copy: '在电影票旁留一段短短的备注。下次打开「我的」，写过的观影随笔就放在一起。',
  },
  {
    title: '按月回看', Icon: CalendarBlank, heading: '从一个月份，回到那一天。',
    copy: '翻开月份相册，在日历上找到那一场电影。也可以随手点一次随机回看，看看今天会遇到哪张票。',
  },
];

function Illustration({ index }: { index: number }) {
  if (index === 1) return <div className="intro-note">
    <img src="/guide/2.png" alt="雨夜列车" />
    <div><small>2026.10.05</small><h3>雨夜列车</h3><p>散场时，窗外也在下雨。<br />我们沿着站台慢慢走回去。</p></div>
  </div>;
  if (index === 2) return <div className="intro-albums">
    {['10', '09'].map((month, i) => <figure key={month}>
      <div>{[1, 2].map(n => <img key={n} alt="" src={'/guide/' + (n + i * 3) + '.png'} />)}</div>
      <figcaption>2026 年 {Number(month)} 月</figcaption>
    </figure>)}
  </div>;
  return <div className="intro-tickets">
    <img src="/guide/2.png" alt="雨夜列车海报" />
    <img src="/guide/1.png" alt="海边来信海报" />
    <img src="/guide/3.png" alt="电影院纸质票根" />
  </div>;
}

export default function Introduction({ signedIn }: { signedIn: boolean }) {
  const [feature, setFeature] = useState(0);
  const [evening, setEvening] = useState(false);
  const enter = signedIn ? '/tickets' : '/login';
  useEffect(() => { document.title = 'keepsite · 个人观影手记'; }, []);
  return <main className="introduction">
    <header className="intro-nav">
      <Brand />
      <nav aria-label="产品导航">
        <a href="#features">功能介绍</a>
        <a href="/download/android?from=about">下载应用</a>
        <a className="intro-sign-in" href={enter}>{signedIn ? '进入票夹' : '登录'}<ArrowRight size={16} /></a>
      </nav>
    </header>
    <section className="intro-hero" aria-labelledby="intro-title">
      <div className="intro-art" data-evening={evening} aria-hidden="true" />
      <div className="intro-message">
        <span className="intro-script">Film Journal</span>
        <h1 id="intro-title">散场以后，<br />记忆还在放映。</h1>
        <p>用一张电影票，记住一场电影。<br />收藏原票与海报，写下感受，按月回看。</p>
        <div className="intro-links">
          <a className="primary-button" href={enter}>{signedIn ? '打开我的票夹' : '开始使用'}<ArrowRight size={18} /></a>
          <a className="intro-download" href="/download/android?from=about"><DeviceMobile size={20} />下载 Android</a>
        </div>
      </div>
      <button type="button" className="intro-light" aria-label={evening ? '切换到白天插画' : '切换到傍晚插画'}
        onClick={() => setEvening(!evening)}>
        {evening ? <Sun size={19} /> : <MoonStars size={19} />}{evening ? '日场' : '晚场'}
      </button>
    </section>
    <section className="intro-features" id="features" aria-label="功能介绍">
      <div className="intro-switch" role="group" aria-label="查看功能示例">
        {features.map(({ title, Icon }, index) => <button type="button" key={title} aria-pressed={feature === index}
          onClick={() => setFeature(index)}><Icon size={20} />{title}</button>)}
      </div>
      <div className="intro-stage" key={feature}>
        <div className="intro-demo"><Illustration index={feature} /></div>
        <div className="intro-description" aria-live="polite">
          <span className="eyebrow">0{feature + 1} / 03</span>
          <h2>{features[feature].heading}</h2>
          <p>{features[feature].copy}</p>
          <a href={enter}>{signedIn ? '回到票夹' : '去登录页体验'}<ArrowRight size={17} /></a>
        </div>
      </div>
    </section>
    <footer className="intro-footer">
      <Brand />
      <span>{signedIn ? '你的个人观影手记' : '首次体验可用游客票夹，7 天内绑定登录方式即可保留。'}</span>
      <a href={enter}>{signedIn ? '进入票夹' : '登录 / 注册'}</a>
    </footer>
  </main>;
}
