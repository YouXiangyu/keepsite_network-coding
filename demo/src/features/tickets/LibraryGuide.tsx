import { useState } from 'react';
import { ArrowRight, Check } from '@phosphor-icons/react';
import type { useCoverPreference } from './coverPreference';

const lessons = [
  ['录入自己的电影票', '点「录入电影票」或底栏 ＋，选照片并保存。'],
  ['选一个喜欢的封面', '有匹配海报时优先显示海报，也可以始终显示原票。以后可在「账户与设备」更改。'],
  ['记下观影感受', '点开电影票，在「添加备注」写下感受。片名右侧的刷新按钮可重新识别票面、查找海报。'],
  ['删除一张或多张', '长按票根或点垃圾桶可快速删除。点「选择」后可多选，电脑上还能拖动框选。确认前都能取消。'],
];

export function useLibraryGuide(accountId: string) {
  const key = 'keepsite.guide.v1.' + accountId;
  const [step, setStep] = useState<number | null>(() => {
    try { return localStorage.getItem(key) === 'done' ? null : 0; }
    catch { return 0; }
  });
  const close = () => {
    setStep(null);
    try { localStorage.setItem(key, 'done'); }
    catch { /* Private browsing can limit this preference to the open session. */ }
  };
  return { step, setStep, close };
}

type CoverSetting = ReturnType<typeof useCoverPreference>;

function CoverExamples({ setting }: { setting: CoverSetting }) {
  return <div>
    <fieldset className="guide-covers" disabled={setting.saving || !setting.preference}>
      <legend className="visually-hidden">选择票夹封面</legend>
      {(['poster', 'original'] as const).map(value => <label key={value}>
        <img src={value === 'poster' ? '/guide/1.png' : '/guide/3.png'} alt="" />
        <input type="radio" name="guide-cover" checked={setting.preference === value}
          onChange={() => void setting.save(value)} />
        {value === 'poster' ? '电影海报' : '原票照片'}
      </label>)}
    </fieldset>
    {setting.saving && <small role="status">正在保存偏好…</small>}
    {(setting.error || setting.retryValue) && <div role="alert" className="form-error">{setting.error || '封面设置尚未保存'}
      <button className="text-button" onClick={() => void (setting.retryValue
        ? setting.save(setting.retryValue) : setting.refresh())}>重试设置</button>
    </div>}
  </div>;
}

function Illustration({ step }: { step: number }) {
  const images = step === 0 ? [1, 2] : step === 2 ? [4] : [5, 6];
  return <div className="guide-example">
    <div className="guide-photos" aria-hidden="true">
      {images.map(image => <img key={image} src={'/guide/' + image + '.png'} alt="" />)}
    </div>
    {step === 2 && <span className="example-caption">“夏夜的露天电影。”</span>}
  </div>;
}

export default function LibraryGuide({ guide, setting, guest }: {
  guide: ReturnType<typeof useLibraryGuide>; setting: CoverSetting; guest: boolean;
}) {
  const { step, setStep, close } = guide;
  if (step === null) return null;
  const last = step === lessons.length - 1;
  return <section className="library-guide" data-step={step} aria-label="新手教学">
    {step !== 1 && <Illustration step={step} key={step} />}
    <div className="guide-copy">
      <div className="guide-meta"><span>新手教学 · {step + 1} / {lessons.length}</span></div>
      <div aria-live="polite" aria-atomic="true">
        <h2>{lessons[step][0]}</h2>
        <p>{step === 0 && guest && '新游客自带 6 张示例票。'}{lessons[step][1]}</p>
      </div>
      {step === 1 && <CoverExamples setting={setting} />}
    </div>
    <div className="guide-actions">
      <button className="guide-skip" onClick={close}>跳过教学</button>
      {step > 0 && <button className="text-button" disabled={step === 1 && setting.saving}
        onClick={() => setStep(step - 1)}>上一步</button>}
      <button className="primary-button" disabled={step === 1 && setting.saving} onClick={() => last ? close() : setStep(step + 1)}>
        {last ? '完成教学' : '下一步'}{last ? <Check size={16} /> : <ArrowRight size={16} />}
      </button>
    </div>
  </section>;
}
